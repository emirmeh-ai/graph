import { describe, expect, it } from 'vitest';
import { importerById } from '../src/interop/registry';
import { terraformImporter } from '../src/interop/terraform';
import { allowedAttrs, cleanText } from '../src/interop/terraform/attrs';
import { assignParents } from '../src/interop/terraform/containment';
import { buildEdges } from '../src/interop/terraform/edges';
import { parseAddress, parseTerraform, type TfResource } from '../src/interop/terraform/parse';
import { GUARD_RESOURCES, tfToIr } from '../src/interop/terraform/toIr';
import { containerLevel, typeInfo } from '../src/interop/terraform/typeMap';
import { ICONS } from '../src/icons/library';
import { assertUsableTopology } from './interop-quality';

const icons = new Map(ICONS.map((i) => [i.id, i.svg]));

interface R {
  address: string;
  type: string;
  name: string;
  values?: Record<string, unknown>;
  sensitive_values?: Record<string, unknown>;
  depends_on?: string[];
  mode?: string;
}
const res = (address: string, values: Record<string, unknown> = {}, extra: Partial<R> = {}): R => {
  const parts = address.replace(/\[[^\]]*\]/g, '').split('.');
  const [type, name] = parts.slice(-2);
  return { address, mode: 'managed', type, name, provider_name: 'registry.terraform.io/hashicorp/aws', values, sensitive_values: {}, ...extra } as R;
};
const state = (root: { resources?: R[]; child_modules?: unknown[] }, fv = '1.0') =>
  JSON.stringify({ format_version: fv, terraform_version: '1.5.0', values: { root_module: root } });

const awsState = () =>
  state({
    resources: [
      res('aws_vpc.main', { id: 'vpc-0001', cidr_block: '10.0.0.0/16', tags: { Name: 'main' } }),
      res('aws_subnet.a', { id: 'subnet-0001', vpc_id: 'vpc-0001', cidr_block: '10.0.1.0/24' }),
      res('aws_instance.web', { id: 'i-0001', subnet_id: 'subnet-0001', ami: 'ami-1', instance_type: 't3.micro' }),
      res('aws_s3_bucket.logs', { id: 'my-logs-bucket', bucket: 'my-logs-bucket' }),
      res('aws_instance.app', { id: 'i-0002', subnet_id: 'subnet-0001' }, { depends_on: ['aws_s3_bucket.logs'] }),
    ],
  });

describe('parse', () => {
  it('reads state with child modules and skips data sources', () => {
    const p = parseTerraform(
      state({
        resources: [res('aws_vpc.main', { id: 'vpc-1' }), res('data.aws_ami.x', { id: 'ami-1' }, { mode: 'data' })],
        child_modules: [{ address: 'module.net', resources: [res('module.net.aws_subnet.s["a.b"]', { id: 'subnet-1' })], child_modules: [] }],
      }),
    );
    expect(p.source).toBe('state');
    expect(p.resources.map((r) => r.address)).toEqual(['aws_vpc.main', 'module.net.aws_subnet.s["a.b"]']);
    expect(p.dataSkipped).toBe(1);
    expect(p.resources[1].scope).toEqual(['net']);
  });

  it('parses addresses with dotted keys and modules', () => {
    expect(parseAddress('module.a["x.y"].module.b[0].aws_vpc.main[1]')).toEqual({ modules: ['module.a["x.y"]', 'module.b[0]'], mode: 'managed', type: 'aws_vpc', name: 'main', index: '1' });
    expect(parseAddress('data.aws_ami.x')?.mode).toBe('data');
    expect(parseAddress('nonsense')).toBeUndefined();
  });

  it('refuses unknown major versions, missing versions, bad JSON and non-terraform JSON', () => {
    expect(() => parseTerraform(state({ resources: [] }, '2.0'))).toThrow(/Unsupported format_version/);
    expect(() => parseTerraform(JSON.stringify({ values: { root_module: {} } }))).toThrow(/no format_version/);
    expect(() => parseTerraform(JSON.stringify({ format_version: 'abc' }))).toThrow(/Unrecognised/);
    expect(() => parseTerraform('{nope')).toThrow(/Not valid JSON/);
    expect(() => parseTerraform('[]')).toThrow(/not an object/);
    expect(() => parseTerraform(JSON.stringify({ format_version: '1.0' }))).toThrow(/root_module/);
  });

  it('accepts older minor and major 0 formats', () => {
    expect(parseTerraform(state({ resources: [res('aws_vpc.m')] }, '0.1')).resources).toHaveLength(1);
    expect(parseTerraform(state({ resources: [res('aws_vpc.m')] }, '1.2')).resources).toHaveLength(1);
  });
});

describe('edges', () => {
  it('links id matches, depends_on, dedupes and drops self edges and data sources', () => {
    const p = parseTerraform(awsState());
    const { edges } = buildEdges(p);
    const key = (e: { from: number; to: number }) => `${p.resources[e.from].address}>${p.resources[e.to].address}`;
    const ks = edges.map(key);
    expect(ks).toContain('aws_subnet.a>aws_vpc.main');
    expect(ks).toContain('aws_instance.web>aws_subnet.a');
    expect(ks).toContain('aws_instance.app>aws_s3_bucket.logs');
    expect(new Set(ks).size).toBe(ks.length);
    expect(edges.every((e) => e.from !== e.to)).toBe(true);
  });

  it('never matches ids flagged sensitive or shared by two resources', () => {
    const p = parseTerraform(
      state({
        resources: [
          res('aws_a.one', { id: 'shared-id-1' }),
          res('aws_a.two', { id: 'shared-id-1' }),
          res('aws_b.x', { ref: 'shared-id-1', other: 'secret-id-xyz' }, { sensitive_values: { other: true } }),
          res('aws_c.secret', { id: 'secret-id-xyz' }),
        ],
      }),
    );
    expect(buildEdges(p).edges).toEqual([]);
  });

  const planJson = JSON.stringify({
    format_version: '1.1',
    terraform_version: '1.3.0',
    planned_values: {
      root_module: {
        resources: [res('aws_vpc.main', { cidr_block: '10.0.0.0/16' })],
        child_modules: [
          {
            address: 'module.app',
            resources: [res('module.app.aws_instance.web[0]', {}), res('module.app.aws_instance.web[1]', {}), res('module.app.aws_security_group.sg', {})],
          },
        ],
      },
    },
    configuration: {
      root_module: {
        resources: [{ address: 'aws_vpc.main', mode: 'managed', type: 'aws_vpc', name: 'main', expressions: {} }],
        module_calls: {
          app: {
            expressions: { vpc_id: { references: ['aws_vpc.main.id', 'aws_vpc.main'] } },
            module: {
              resources: [
                { address: 'aws_instance.web', mode: 'managed', type: 'aws_instance', name: 'web', expressions: { vpc_security_group_ids: { references: ['aws_security_group.sg.id', 'aws_security_group.sg'] } }, depends_on: ['data.aws_ami.x'] },
                { address: 'aws_security_group.sg', mode: 'managed', type: 'aws_security_group', name: 'sg', expressions: { vpc_id: { references: ['var.vpc_id'] } } },
              ],
              outputs: {},
            },
          },
        },
      },
    },
  });

  it('follows plan configuration references through module variables', () => {
    const p = parseTerraform(planJson);
    expect(p.source).toBe('plan');
    const ks = buildEdges(p).edges.map((e) => `${p.resources[e.from].address}>${p.resources[e.to].address}`);
    expect(ks).toContain('module.app.aws_security_group.sg>aws_vpc.main');
    expect(ks).toContain('module.app.aws_instance.web[0]>module.app.aws_security_group.sg');
    expect(ks).toContain('module.app.aws_instance.web[1]>module.app.aws_security_group.sg');
  });

  it('follows module outputs', () => {
    const p = parseTerraform(
      JSON.stringify({
        format_version: '1.1',
        planned_values: { root_module: { resources: [res('aws_instance.web', {})], child_modules: [{ address: 'module.net', resources: [res('module.net.aws_subnet.s', {})] }] } },
        configuration: {
          root_module: {
            resources: [{ address: 'aws_instance.web', mode: 'managed', type: 'aws_instance', name: 'web', expressions: { subnet_id: { references: ['module.net.subnet_id'] } } }],
            module_calls: { net: { module: { resources: [{ mode: 'managed', type: 'aws_subnet', name: 's', expressions: {} }], outputs: { subnet_id: { expression: { references: ['aws_subnet.s.id', 'aws_subnet.s'] } } } } } },
          },
        },
      }),
    );
    expect(buildEdges(p).edges).toEqual([{ from: 0, to: 1 }]);
  });
});

describe('edges: data indirection and name references', () => {
  it('follows a data source to the resource behind its variable, without drawing the data source', () => {
    const p = parseTerraform(
      JSON.stringify({
        format_version: '1.1',
        planned_values: { root_module: { resources: [res('azurerm_resource_group.rg', { name: 'rg' })], child_modules: [{ address: 'module.n', resources: [res('module.n.azurerm_virtual_network.v', { name: 'v' })] }] } },
        configuration: {
          root_module: {
            resources: [{ address: 'azurerm_resource_group.rg', mode: 'managed', type: 'azurerm_resource_group', name: 'rg', expressions: {} }],
            module_calls: {
              n: {
                expressions: { rg_name: { references: ['azurerm_resource_group.rg.name', 'azurerm_resource_group.rg'] } },
                module: {
                  resources: [
                    { address: 'data.azurerm_resource_group.d', mode: 'data', type: 'azurerm_resource_group', name: 'd', expressions: { name: { references: ['var.rg_name'] } } },
                    { address: 'azurerm_virtual_network.v', mode: 'managed', type: 'azurerm_virtual_network', name: 'v', expressions: { resource_group_name: { references: ['data.azurerm_resource_group.d.name', 'data.azurerm_resource_group.d'] } } },
                  ],
                },
              },
            },
          },
        },
      }),
    );
    expect(p.resources).toHaveLength(2);
    expect(buildEdges(p).edges).toEqual([{ from: 1, to: 0 }]);
  });

  it('matches a container named by string (Azure resource group, GCP network)', () => {
    const p = parseTerraform(
      state({
        resources: [
          res('google_compute_network.n', { id: 'n', name: 'my-net' }),
          res('google_compute_subnetwork.s', { id: 's1', name: 's', network: 'my-net' }),
          res('google_compute_subnetwork.t', { id: 't1', name: 't', network: 'projects/p/global/networks/my-net' }),
          res('google_compute_subnetwork.u', { id: 'u1', name: 'u', network: 'other' }),
        ],
      }),
    );
    expect(buildEdges(p).edges).toEqual([{ from: 1, to: 0 }, { from: 2, to: 0 }]);
  });
});

describe('containment and type map', () => {
  it('places a unit in the deepest lower-level container and drops child-to-ancestor edges', () => {
    // 0 vpc(1), 1 subnet(2), 2 instance
    const c = assignParents([1, 2, undefined], [
      { from: 1, to: 0 },
      { from: 2, to: 1 },
      { from: 2, to: 0 },
    ]);
    expect(c.parent).toEqual([undefined, 0, 1]);
    expect(c.edges).toEqual([]);
  });

  it('cannot nest a container inside an equal or deeper one', () => {
    expect(assignParents([2, 2], [{ from: 0, to: 1 }, { from: 1, to: 0 }]).parent).toEqual([undefined, undefined]);
  });

  it('maps types to neutral icons that exist in the library and to service keys', () => {
    for (const t of ['aws_instance', 'aws_lambda_function', 'azurerm_linux_virtual_machine', 'google_compute_instance', 'aws_s3_bucket', 'aws_db_instance', 'google_sql_database_instance']) {
      const i = typeInfo(t);
      expect(icons.has(i.icon ?? '')).toBe(true);
    }
    expect(typeInfo('aws_instance').service).toBe('aws:ec2');
    expect(typeInfo('azurerm_something_new').service).toBe('azure:something');
    expect(typeInfo('azurerm_something_new').icon).toBeUndefined();
    expect(typeInfo('random_pet').service).toBe('random:pet');
    expect(containerLevel('aws_subnet')).toBeGreaterThan(containerLevel('aws_vpc')!);
    expect(containerLevel('azurerm_subnet')).toBeGreaterThan(containerLevel('azurerm_virtual_network')!);
    expect(containerLevel('google_compute_subnetwork')).toBeGreaterThan(containerLevel('google_compute_network')!);
    expect(containerLevel('aws_instance')).toBeUndefined();
  });

  it('every icon id the map names exists', async () => {
    const src = (await import('../src/interop/terraform/typeMap')).typeInfo;
    for (const t of ['aws_ebs_volume', 'aws_lb', 'aws_security_group', 'aws_internet_gateway', 'aws_nat_gateway', 'aws_vpn_gateway', 'aws_route53_zone', 'aws_cloudfront_distribution', 'aws_sqs_queue', 'aws_eks_cluster', 'aws_iam_user', 'azurerm_lb', 'azurerm_network_security_group', 'azurerm_kubernetes_cluster', 'google_pubsub_topic', 'google_dns_managed_zone', 'google_compute_firewall'])
      expect(icons.has(src(t).icon ?? ''), t).toBe(true);
  });
});

describe('IR from state', () => {
  it('nests AWS instance in subnet in VPC and keeps other edges', () => {
    const ir = tfToIr(parseTerraform(awsState()), icons);
    const vpc = ir.groups.find((g) => g.attrs?.tf_address === 'aws_vpc.main')!;
    const sub = ir.groups.find((g) => g.attrs?.tf_address === 'aws_subnet.a')!;
    expect(sub.group).toBe(vpc.id);
    const web = ir.nodes.find((n) => n.attrs?.tf_address === 'aws_instance.web')!;
    expect(web.group).toBe(sub.id);
    expect(vpc.attrs?.tf_cidr).toBe('10.0.0.0/16');
    const app = ir.nodes.find((n) => n.attrs?.tf_address === 'aws_instance.app')!;
    const bucket = ir.nodes.find((n) => n.attrs?.tf_address === 'aws_s3_bucket.logs')!;
    expect(ir.edges.map((e) => `${e.from}>${e.to}`)).toEqual([`${app.id}>${bucket.id}`]);
    expect(web.style?.image).toMatch(/^data:image\/svg\+xml,/);
  });

  it('nests Azure RG > vnet > subnet and GCP network > subnetwork', () => {
    const azure = tfToIr(
      parseTerraform(
        state({
          resources: [
            res('azurerm_resource_group.rg', { id: '/subscriptions/x/resourceGroups/rg', name: 'rg', location: 'westeurope' }),
            res('azurerm_virtual_network.vn', { id: '/subscriptions/x/vn', resource_group_name: 'rg', address_space: ['10.1.0.0/16'], depends_on: [] }, { depends_on: ['azurerm_resource_group.rg'] }),
            res('azurerm_subnet.s', { id: '/subscriptions/x/vn/subnets/s', virtual_network_name: 'vn', address_prefixes: ['10.1.1.0/24'] }, { depends_on: ['azurerm_virtual_network.vn'] }),
            res('azurerm_network_interface.nic', { id: '/subscriptions/x/nic', ip_configuration: [{ subnet_id: '/subscriptions/x/vn/subnets/s' }] }),
          ],
        }),
      ),
      icons,
    );
    const g = (a: string) => azure.groups.find((x) => x.attrs?.tf_address === a)!;
    expect(g('azurerm_virtual_network.vn').group).toBe(g('azurerm_resource_group.rg').id);
    expect(g('azurerm_subnet.s').group).toBe(g('azurerm_virtual_network.vn').id);
    expect(azure.nodes[0].group).toBe(g('azurerm_subnet.s').id);

    const gcp = tfToIr(
      parseTerraform(
        state({
          resources: [
            res('google_compute_network.n', { id: 'projects/p/global/networks/n', self_link: 'https://x/networks/n' }),
            res('google_compute_subnetwork.s', { id: 'projects/p/regions/r/subnetworks/s', network: 'https://x/networks/n', ip_cidr_range: '10.2.0.0/24', region: 'us-central1' }),
            res('google_compute_instance.vm', { id: 'projects/p/zones/z/instances/vm', network_interface: [{ subnetwork: 'projects/p/regions/r/subnetworks/s' }] }),
          ],
        }),
      ),
      icons,
    );
    const sn = gcp.groups.find((x) => x.attrs?.tf_type === 'google_compute_subnetwork')!;
    expect(sn.group).toBe(gcp.groups.find((x) => x.attrs?.tf_type === 'google_compute_network')!.id);
    expect(sn.attrs?.tf_region).toBe('us-central1');
    expect(gcp.nodes[0].group).toBe(sn.id);
  });

  it('draws modules as frames or collapsed boxes on request', () => {
    const json = state({
      resources: [res('aws_s3_bucket.root', { id: 'root-bucket' })],
      child_modules: [
        { address: 'module.app', resources: [res('module.app.aws_instance.a', { id: 'i-aaaaaa' }), res('module.app.aws_instance.b', { id: 'i-bbbbbb', peer: 'i-aaaaaa' })], child_modules: [{ address: 'module.app.module.db', resources: [res('module.app.module.db.aws_db_instance.d', { id: 'db-dddddd', peer: 'i-aaaaaa' })] }] },
        { address: 'module.other', resources: [res('module.other.aws_sqs_queue.q', { id: 'queue-qqqqqq', peer: 'root-bucket' })] },
      ],
    });
    const groups = tfToIr(parseTerraform(json), icons, { modules: 'groups' });
    const app = groups.groups.find((g) => g.attrs?.tf_address === 'module.app')!;
    const db = groups.groups.find((g) => g.attrs?.tf_address === 'module.app.module.db')!;
    expect(db.group).toBe(app.id);
    expect(groups.nodes.find((n) => n.attrs?.tf_address?.endsWith('aws_instance.a'))!.group).toBe(app.id);

    const collapsed = tfToIr(parseTerraform(json), icons, { modules: 'collapsed' });
    expect(collapsed.nodes.map((n) => n.label.split(' (')[0]).sort()).toEqual(['module.app', 'module.other', 'root'].sort());
    expect(collapsed.nodes.find((n) => n.attrs?.tf_address === 'module.app')!.attrs?.tf_resources).toBe('3');
    expect(collapsed.edges).toHaveLength(1);
    const none = tfToIr(parseTerraform(json), icons);
    expect(none.groups).toHaveLength(0);
  });

  it('warns above the guard and suggests collapsed modules', () => {
    const many = Array.from({ length: GUARD_RESOURCES + 1 }, (_, i) => res(`aws_sqs_queue.q${i}`, { id: `queue-${i}xxxx` }));
    const ir = tfToIr(parseTerraform(state({ resources: many })), icons);
    expect(ir.warnings.join()).toMatch(/501 resources.*modules=collapsed/);
    const few = tfToIr(parseTerraform(state({ resources: many.slice(0, 5) })), icons);
    expect(few.warnings.join()).not.toMatch(/crowded/);
  });

  it('refuses a file with no managed resources', () => {
    expect(() => tfToIr(parseTerraform(state({ resources: [res('data.aws_ami.x', {}, { mode: 'data' })] })), icons)).toThrow(/No managed resources/);
  });
});

const SECRET = 'S3CR3T-hunter2-do-not-leak';
describe('secrets and hostile input', () => {
  const secretState = state({
    resources: [
      res('aws_db_instance.db', { id: 'db-0001', name: 'orders', password: SECRET, connection: { token: SECRET }, user_data: `#!/bin/sh\nexport KEY=${SECRET}`, tags: { Owner: SECRET, Name: 'orders-db' } }, { sensitive_values: { password: true, connection: { token: true } } }),
      res('aws_secretsmanager_secret_version.v', { id: 'sv-0001', secret_string: SECRET }, { sensitive_values: { secret_string: true } }),
      res('aws_iam_access_key.k', { id: 'AKIAFAKEFAKEFAKE', secret: SECRET, name: SECRET }, { sensitive_values: { id: true, name: true, secret: true } }),
    ],
  });

  it('never puts a seeded secret in the output XML', async () => {
    const out = await terraformImporter.import({ name: 'state.json', text: secretState });
    const xml = out.pages[0].modelXml;
    expect(xml).not.toContain(SECRET);
    expect(xml).not.toContain('AKIAFAKEFAKEFAKE');
    expect(xml).not.toContain('KEY=');
    expect(xml).toContain('orders');
    expect(xml).toContain('tf_address="aws_db_instance.db"');
  }, 60_000);

  it('allow-list output holds only the named keys', () => {
    const p = parseTerraform(secretState);
    const a = allowedAttrs(p.resources[0] as TfResource, 'aws:rds');
    expect(Object.keys(a).sort()).toEqual(['tf_address', 'tf_id', 'tf_name', 'tf_service', 'tf_type']);
    const k = allowedAttrs(p.resources[2] as TfResource, 'aws:iam');
    expect(k.tf_id).toBeUndefined();
    expect(k.tf_name).toBeUndefined();
  });

  it('keeps hostile labels plain, capped and inert', async () => {
    const evil = '<img src=x onerror=alert(1)>"&‮\u0000\nline2' + 'A'.repeat(100000);
    const json = state({
      resources: [
        res('aws_instance.__proto__', { id: 'i-0001', name: evil }),
        res('aws_instance.constructor', { id: 'i-0002', name: '<script>alert(1)</script>', cidr_block: '<b>bad</b>', region: '"><x>' }),
        res('aws_instance.web["a"]', { id: 'i-0003', peer: 'i-0001', 'bad key"><x': '1' }),
      ],
    }).replace('"cidr_block"', '"__proto__":{"polluted":1},"cidr_block"');
    const out = await terraformImporter.import({ name: 'x.json', text: json });
    const xml = out.pages[0].modelXml;
    expect(xml).not.toContain('<script');
    expect(xml).not.toContain('<img');
    expect(xml).not.toContain('‮');
    expect(xml).not.toContain('"><x');
    expect(xml.length).toBeLessThan(20000);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(xml).toMatch(/html=0/);
    expect(new DOMParser().parseFromString(xml, 'application/xml').querySelector('parsererror')).toBeNull();
    expect(cleanText('a\u0007b')).toBe('a b');
    expect(cleanText('x'.repeat(500)).length).toBe(200);
  }, 60_000);

  it('survives pathological structure without hanging', () => {
    const deep = '['.repeat(5000) + '"leaf"' + ']'.repeat(5000);
    const p = parseTerraform(state({ resources: [res('aws_a.b', { id: 'id-abcdef' })] }).replace('"id":"id-abcdef"', `"id":"id-abcdef","nest":${deep}`));
    expect(buildEdges(p).edges).toEqual([]);
    const nestedMods = (n: number): unknown => (n ? { address: `module.m${n}`, resources: [], child_modules: [nestedMods(n - 1)] } : { address: 'module.end', resources: [res('module.end.aws_a.c')] });
    expect(parseTerraform(state({ resources: [res('aws_a.r')], child_modules: [nestedMods(200)] })).resources).toHaveLength(1);
  });
});

describe('registry wiring and quality', () => {
  it('the registry loads the real importer', async () => {
    const imp = await importerById('terraform').load();
    const out = await imp.import({ name: 'a.json', text: awsState() });
    expect(out.pages).toHaveLength(1);
    expect(importerById('terraform').sniff(awsState().slice(0, 4096))).toBe(true);
  }, 60_000);

  it('a small state passes assertUsableTopology', async () => {
    const out = await terraformImporter.import({ name: 'a.json', text: awsState() });
    const ir = tfToIr(parseTerraform(awsState()), icons);
    await assertUsableTopology(out.pages[0].modelXml, { expected: { vertices: ir.nodes.length + ir.groups.length, edges: ir.edges.length } });
  }, 120_000);
});

describe('hostile plans (M4) and sensitive tags (L4)', () => {
  it('17,500 instances of one resource with 2,000 references to it finish in seconds and are capped', () => {
    const web = Array.from({ length: 17_500 }, (_, i) => res(`aws_instance.web[${i}]`, { id: `i-${String(i).padStart(8, '0')}` }));
    const lb = Array.from({ length: 2_000 }, (_, i) => res(`aws_lb.front[${i}]`, { id: `lb-${String(i).padStart(8, '0')}` }));
    const refs = Array.from({ length: 2_000 }, (_, i) => `aws_instance.web[${i}]`);
    const plan = JSON.stringify({
      format_version: '1.1',
      terraform_version: '1.5.0',
      planned_values: { root_module: { resources: [...web, ...lb] } },
      configuration: {
        root_module: {
          resources: [
            { address: 'aws_lb.front', mode: 'managed', type: 'aws_lb', name: 'front', expressions: { instances: { references: refs } } },
            { address: 'aws_instance.web', mode: 'managed', type: 'aws_instance', name: 'web', expressions: { peers: { references: refs } } },
          ],
        },
      },
    });
    const t = performance.now();
    const parsed = parseTerraform(plan);
    const { edges, warnings } = buildEdges(parsed);
    const ms = performance.now() - t;
    expect(ms).toBeLessThan(8000);
    expect(edges.length).toBeLessThanOrEqual(100_000);
    expect(warnings.length).toBeLessThan(200);
  }, 60_000);

  it('does not use a Name tag the state marks sensitive as the label', () => {
    const r = res('aws_instance.web', { id: 'i-1', tags: { Name: 'SECRET-TOKEN-123', env: 'prod' } }, { sensitive_values: { tags: { Name: true } } });
    const graph = tfToIr(parseTerraform(state({ resources: [r] })), icons);
    expect(JSON.stringify(graph)).not.toContain('SECRET-TOKEN-123');
    expect(graph.nodes.length).toBe(1);
  });
});
