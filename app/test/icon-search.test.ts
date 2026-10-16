import { describe, expect, it } from 'vitest';
import { loadIcons } from '../src/icons';
import { matchesIcon, normalizeSearch } from '../src/icons/search';

describe('normalizeSearch and matchesIcon', () => {
  const icon = { label: 'Load balancer', category: 'Network', tags: ['alb', 'elb', 'lb'] };

  it('ignores case, accents and punctuation', () => {
    expect(normalizeSearch('  Pub/Sub – Café ')).toBe('pub sub cafe');
    expect(matchesIcon({ label: 'Message queue', category: 'x', tags: ['pub/sub', 'sqs'] }, 'PUB-SUB')).toBe(true);
  });

  it('needs every typed word, in any order, inside a word is enough', () => {
    expect(matchesIcon(icon, 'balancer load')).toBe(true);
    expect(matchesIcon(icon, 'load bal')).toBe(true);
    expect(matchesIcon(icon, 'load firewall')).toBe(false);
    expect(matchesIcon(icon, '')).toBe(true);
    expect(matchesIcon(icon, '   ')).toBe(true);
  });

  it('a name typed without spaces finds the spaced form', () => {
    expect(matchesIcon({ label: 'Route 53', category: 'x', tags: [] }, 'route53')).toBe(true);
    expect(matchesIcon({ label: 'Key vault', category: 'x', tags: [] }, 'keyvault')).toBe(true);
  });
});

/**
 * Service and product names people type to find a building block, by provider. They are search words, not artwork: each must find
 * at least one built-in, vendor-neutral icon (the official artwork stays a user-imported pack, see docs/decisions/p1-aws-icons.md).
 */
const AWS = ['ec2', 's3', 'lambda', 'rds', 'aurora', 'dynamodb', 'vpc', 'cloudfront', 'route 53', 'elb', 'alb', 'nlb', 'sqs', 'sns', 'eks', 'ecs', 'fargate', 'iam', 'kms', 'cloudwatch', 'cloudtrail', 'api gateway', 'kinesis', 'redshift', 'athena', 'glue', 'emr', 'sagemaker', 'step functions', 'eventbridge', 'secrets manager', 'waf', 'shield', 'cognito', 'elasticache', 'efs', 'ebs', 'direct connect', 'transit gateway', 'nat gateway', 'internet gateway', 'opensearch', 'ecr', 'codepipeline', 'cloudformation', 'systems manager', 'guardduty', 'backup', 'snowball'];
const AZURE = ['virtual machine', 'vmss', 'app service', 'azure functions', 'aks', 'cosmos db', 'sql database', 'blob storage', 'key vault', 'front door', 'application gateway', 'load balancer', 'expressroute', 'vnet', 'nsg', 'entra', 'event hub', 'service bus', 'logic apps', 'azure monitor', 'log analytics', 'sentinel', 'defender', 'acr', 'azure cdn', 'api management', 'azure devops', 'bastion', 'azure firewall', 'event grid', 'data factory', 'synapse', 'databricks', 'redis cache'];
const GCP = ['compute engine', 'gke', 'cloud run', 'cloud functions', 'cloud sql', 'bigquery', 'pub/sub', 'cloud storage', 'spanner', 'firestore', 'bigtable', 'cloud cdn', 'cloud armor', 'interconnect', 'dataflow', 'dataproc', 'vertex ai', 'cloud build', 'cloud dns', 'cloud nat', 'memorystore', 'cloud logging', 'secret manager', 'anthos'];
const CLOUDFLARE = ['workers', 'r2', 'pages', 'd1', 'workers kv', 'zero trust', 'tunnel', 'ddos', 'dns', 'cdn'];
const COMMON = ['kubernetes', 'docker', 'terraform', 'jenkins', 'github', 'gitlab', 'postgres', 'mysql', 'mongodb', 'redis', 'kafka', 'rabbitmq', 'nginx', 'prometheus', 'grafana', 'elasticsearch', 'vault', 'ansible', 'consul', 'istio', 'haproxy', 'cassandra', 'sqlite', 'oracle', 'vpn', 'firewall', 'router', 'switch', 'load balancer', 'proxy', 'dns', 'cdn', 'user', 'mobile', 'browser', 'database', 'queue', 'cache', 'storage', 'server', 'cloud', 'api', 'microservice', 'container', 'function', 'lock', 'key', 'mail', 'monitor', 'log', 'cron', 'webhook', 'sso', 'ldap', 'ntp', 'dhcp', 'bgp', 'ospf', 'mpls', 'sd-wan', 'wifi', 'access point', 'printer', 'camera', 'iot', 'sensor', 'gateway'];

describe('built-in icon search finds the names people type', async () => {
  const { icons } = await loadIcons();
  const missing = (list: string[]) => list.filter((q) => !icons.some((i) => matchesIcon(i, q)));

  it('has a sensible number of built-in icons', () => {
    expect(icons.length).toBeGreaterThanOrEqual(70);
    expect(new Set(icons.map((i) => i.id)).size).toBe(icons.length);
  });

  it.each([
    ['AWS', AWS],
    ['Azure', AZURE],
    ['Google Cloud', GCP],
    ['Cloudflare', CLOUDFLARE],
    ['general tools and devices', COMMON],
  ])('%s names', (_name, list) => {
    expect(missing(list as string[])).toEqual([]);
  });
});
