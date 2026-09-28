/**
 * Generates synthetic .drawio fixtures and the libavoid perf graph.
 * Deterministic: seeded RNG, no timestamps. .drawio files go to <repo>/fixtures, perf graph to spikes/fixtures.
 * Synthetic files only approximate what draw.io writes; they are a stand-in
 * until real files are collected (see docs/decisions/fixtures.md).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', '..', 'fixtures');
const perfOut = join(here, '..', 'fixtures');
mkdirSync(out, { recursive: true });

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type Attrs = Record<string, string | number>;
const attrStr = (a: Attrs) => Object.entries(a).map(([k, v]) => ` ${k}="${esc(String(v))}"`).join('');

interface Vertex {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  style: string;
  parent?: string;
  attrs?: Attrs;
}
interface Edge {
  id: string;
  from: string;
  to: string;
  style: string;
  label?: string;
  points?: [number, number][];
  attrs?: Attrs;
}

function vertexXml(v: Vertex): string {
  const geo = `<mxGeometry x="${v.x}" y="${v.y}" width="${v.w}" height="${v.h}" as="geometry"/>`;
  const cell = `<mxCell style="${esc(v.style)}" vertex="1" parent="${v.parent ?? '1'}">${geo}</mxCell>`;
  if (v.attrs) return `<object label="${esc(v.label)}" id="${v.id}"${attrStr(v.attrs)}>${cell}</object>`;
  return `<mxCell id="${v.id}" value="${esc(v.label)}" style="${esc(v.style)}" vertex="1" parent="${v.parent ?? '1'}">${geo}</mxCell>`;
}

function edgeXml(e: Edge): string {
  const pts = e.points?.length
    ? `<Array as="points">${e.points.map(([x, y]) => `<mxPoint x="${x}" y="${y}"/>`).join('')}</Array>`
    : '';
  const geo = `<mxGeometry relative="1" as="geometry">${pts}</mxGeometry>`;
  const common = `style="${esc(e.style)}" edge="1" parent="1" source="${e.from}" target="${e.to}"`;
  if (e.attrs) {
    return `<object label="${esc(e.label ?? '')}" id="${e.id}"${attrStr(e.attrs)}><mxCell ${common}>${geo}</mxCell></object>`;
  }
  return `<mxCell id="${e.id}" value="${esc(e.label ?? '')}" ${common}>${geo}</mxCell>`;
}

function model(verts: Vertex[], edges: Edge[]): string {
  return (
    `<mxGraphModel dx="1200" dy="800" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1600" pageHeight="1200" math="0" shadow="0">` +
    `<root><mxCell id="0"/><mxCell id="1" parent="0"/>` +
    verts.map(vertexXml).join('') +
    edges.map(edgeXml).join('') +
    `</root></mxGraphModel>`
  );
}

const compress = (xml: string) => deflateRawSync(Buffer.from(encodeURIComponent(xml))).toString('base64');

function file(pages: { name: string; xml: string; compressed?: boolean }[]): string {
  const d = pages
    .map((p, i) => `<diagram id="page${i}" name="${esc(p.name)}">${p.compressed ? compress(p.xml) : p.xml}</diagram>`)
    .join('');
  return `<mxfile host="synthetic" version="24.0.0">${d}</mxfile>\n`;
}

const save = (name: string, xml: string) => writeFileSync(join(out, name), xml);

const ORTHO = 'edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;';
const ROUTER = 'shape=mxgraph.cisco.routers.router;fillColor=#036897;strokeColor=#ffffff;html=1;';
const SWITCH = 'shape=mxgraph.cisco.switches.workgroup_switch;fillColor=#036897;strokeColor=#ffffff;html=1;';
const HOST = 'rounded=1;whiteSpace=wrap;html=1;fillColor=#dae8fc;strokeColor=#6c8ebf;';

// 1. Campus network: typed links, device metadata, one edge with waypoints.
{
  const v: Vertex[] = [];
  const e: Edge[] = [];
  v.push({ id: 'r1', label: 'edge-rtr-1', x: 360, y: 40, w: 60, h: 40, style: ROUTER, attrs: { hostname: 'edge-rtr-1', mgmt_ip: '10.0.0.1', vendor: 'cisco' } });
  v.push({ id: 'r2', label: 'edge-rtr-2', x: 560, y: 40, w: 60, h: 40, style: ROUTER, attrs: { hostname: 'edge-rtr-2', mgmt_ip: '10.0.0.2', vendor: 'cisco' } });
  for (let i = 0; i < 4; i++) {
    v.push({ id: `sw${i}`, label: `dist-sw-${i + 1}`, x: 160 + i * 220, y: 200, w: 60, h: 40, style: SWITCH, attrs: { hostname: `dist-sw-${i + 1}`, mgmt_ip: `10.0.1.${i + 1}`, vendor: 'juniper' } });
    for (let j = 0; j < 3; j++) {
      v.push({ id: `h${i}_${j}`, label: `host-${i}${j}`, x: 100 + i * 220 + j * 70, y: 380, w: 60, h: 30, style: HOST });
      e.push({ id: `eh${i}_${j}`, from: `sw${i}`, to: `h${i}_${j}`, style: `${ORTHO}strokeColor=#666666;`, attrs: { link_type: 'copper', cable: 'cat6', port_a: `ge-0/0/${j}`, port_b: 'eth0' } });
    }
    e.push({ id: `eu${i}a`, from: 'r1', to: `sw${i}`, style: `${ORTHO}strokeColor=#d79b00;strokeWidth=2;`, attrs: { link_type: 'fiber', cable: 'om4', port_a: `Te1/0/${i}`, port_b: 'xe-0/0/0', vlan: '10,20' } });
    e.push({ id: `eu${i}b`, from: 'r2', to: `sw${i}`, style: `${ORTHO}strokeColor=#d79b00;strokeWidth=2;dashed=1;`, points: [[600 + i * 10, 130 + i * 15], [190 + i * 220, 130 + i * 15]], attrs: { link_type: 'fiber', cable: 'om4', port_a: `Te1/0/${i}`, port_b: 'xe-0/0/1' } });
  }
  e.push({ id: 'e_r1r2', from: 'r1', to: 'r2', style: `${ORTHO}strokeColor=#b85450;strokeWidth=3;`, label: 'vPC peer', attrs: { link_type: 'fiber', cable: 'os2' } });
  save('network-campus.drawio', file([{ name: 'Campus', xml: model(v, e) }]));
}

// 2. Cloud architecture: nested containers (parent relationships), labels with HTML.
{
  const v: Vertex[] = [];
  const e: Edge[] = [];
  v.push({ id: 'vpc', label: 'VPC 10.0.0.0/16', x: 40, y: 40, w: 900, h: 520, style: 'points=[];outlineConnect=0;gradientColor=none;html=1;whiteSpace=wrap;fontSize=12;container=1;collapsible=0;dashed=0;strokeColor=#248814;' });
  for (const [i, az] of ['a', 'b'].entries()) {
    v.push({ id: `az${az}`, label: `AZ ${az}`, x: 20 + i * 430, y: 40, w: 400, h: 440, style: 'rounded=0;whiteSpace=wrap;html=1;container=1;dashed=1;fillColor=none;', parent: 'vpc' });
    v.push({ id: `pub${az}`, label: `public-${az}`, x: 20, y: 40, w: 360, h: 150, style: 'rounded=0;whiteSpace=wrap;html=1;container=1;fillColor=#e9f3e6;', parent: `az${az}` });
    v.push({ id: `priv${az}`, label: `private-${az}`, x: 20, y: 230, w: 360, h: 150, style: 'rounded=0;whiteSpace=wrap;html=1;container=1;fillColor=#e6f0fa;', parent: `az${az}` });
    v.push({ id: `alb${az}`, label: '<b>ALB</b><br>listener :443', x: 30, y: 40, w: 90, h: 60, style: 'sketch=0;outlineConnect=0;fontColor=#232F3E;fillColor=#8C4FFF;strokeColor=#ffffff;dashed=0;shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.elastic_load_balancing;whiteSpace=wrap;html=1;', parent: `pub${az}`, attrs: { aws_arn: `arn:aws:elasticloadbalancing:::${az}`, cost_usd_month: 22.5 } });
    v.push({ id: `ec2${az}`, label: 'app', x: 30, y: 40, w: 90, h: 60, style: 'sketch=0;outlineConnect=0;fillColor=#ED7100;strokeColor=#ffffff;shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.ec2;whiteSpace=wrap;html=1;', parent: `priv${az}`, attrs: { instance_type: 't3.medium' } });
    e.push({ id: `e_lb_${az}`, from: `alb${az}`, to: `ec2${az}`, style: ORTHO, attrs: { anim_speed: 1.5, anim_color: '#ff6600', anim_direction: 'forward' } });
  }
  v.push({ id: 'rds', label: 'RDS Postgres', x: 380, y: 580, w: 120, h: 60, style: 'sketch=0;outlineConnect=0;fillColor=#C925D1;strokeColor=#ffffff;shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.rds;html=1;' });
  e.push({ id: 'e_a_rds', from: 'ec2a', to: 'rds', style: ORTHO, points: [[300, 500]] });
  e.push({ id: 'e_b_rds', from: 'ec2b', to: 'rds', style: ORTHO, points: [[740, 500]] });
  save('cloud-aws.drawio', file([{ name: 'VPC', xml: model(v, e) }]));
}

// 3. Spine-leaf datacenter: dense crossing edges, exercises hops and nudging.
{
  const v: Vertex[] = [];
  const e: Edge[] = [];
  const spines = 4;
  const leaves = 12;
  for (let s = 0; s < spines; s++)
    v.push({ id: `sp${s}`, label: `spine-${s + 1}`, x: 200 + s * 300, y: 40, w: 80, h: 40, style: SWITCH, attrs: { hostname: `spine-${s + 1}`, role: 'spine' } });
  for (let l = 0; l < leaves; l++) {
    v.push({ id: `lf${l}`, label: `leaf-${l + 1}`, x: 40 + l * 120, y: 300, w: 80, h: 40, style: SWITCH, attrs: { hostname: `leaf-${l + 1}`, role: 'leaf' } });
    for (let s = 0; s < spines; s++)
      e.push({ id: `sl${s}_${l}`, from: `sp${s}`, to: `lf${l}`, style: `${ORTHO}strokeColor=#82b366;`, attrs: { link_type: 'fiber', speed: '100G' } });
  }
  save('network-datacenter.drawio', file([{ name: 'Spine-Leaf', xml: model(v, e) }]));
}

// 4. Multi-page, second page compressed (how draw.io writes by default).
{
  const mk = (n: number, tag: string) => {
    const v: Vertex[] = [];
    const e: Edge[] = [];
    for (let i = 0; i < n; i++) v.push({ id: `${tag}${i}`, label: `${tag} ${i}`, x: 40 + i * 140, y: 60, w: 100, h: 50, style: HOST });
    for (let i = 0; i < n - 1; i++) e.push({ id: `${tag}e${i}`, from: `${tag}${i}`, to: `${tag}${i + 1}`, style: ORTHO });
    return model(v, e);
  };
  save('multipage-compressed.drawio', file([
    { name: 'Overview', xml: mk(5, 'o') },
    { name: 'Detail', xml: mk(6, 'd'), compressed: true },
  ]));
}

// 5. Animation metadata: anim_* attributes, waypoints and draw.io's native flowAnimation.
{
  const v: Vertex[] = [
    { id: 'src', label: 'Client', x: 40, y: 100, w: 100, h: 50, style: HOST },
    { id: 'gw', label: 'Gateway', x: 320, y: 100, w: 100, h: 50, style: HOST },
    { id: 'svc', label: 'Service', x: 600, y: 240, w: 100, h: 50, style: HOST },
    { id: 'db', label: 'DB', x: 600, y: 420, w: 100, h: 50, style: HOST },
  ];
  const e: Edge[] = [
    { id: 'f1', from: 'src', to: 'gw', style: `${ORTHO}flowAnimation=1;`, attrs: { anim_speed: 1, anim_color: '#0066ff', anim_direction: 'forward', anim_flow: 'req' } },
    { id: 'f2', from: 'gw', to: 'svc', style: `${ORTHO}flowAnimation=1;`, points: [[370, 265]], attrs: { anim_speed: 2, anim_color: '#00aa55', anim_direction: 'forward', anim_flow: 'req' } },
    { id: 'f3', from: 'svc', to: 'db', style: ORTHO, attrs: { anim_speed: 0.5, anim_color: '#cc0000', anim_direction: 'both', anim_flow: 'sql' } },
    { id: 'f4', from: 'svc', to: 'src', style: ORTHO, points: [[650, 20], [90, 20]], attrs: { anim_speed: 1, anim_color: '#aa00aa', anim_direction: 'forward', anim_flow: 'resp' } },
  ];
  save('animated-flow.drawio', file([{ name: 'Flow', xml: model(v, e) }]));
}

// 6. Tricky cases seen in real draw.io files: bare style tokens, decimal strings, HTML labels with entities,
// UserObject wrapper, tooltip/link attributes, two layers, dangling edge with source/target points, unicode.
{
  const xml =
    `<mxGraphModel dx="1" dy="1" grid="1" gridSize="10" page="1" pageWidth="827" pageHeight="1169"><root>` +
    `<mxCell id="0"/><mxCell id="1" value="Layer A" parent="0"/><mxCell id="L2" value="Layer B" parent="0" visible="0"/>` +
    `<mxCell id="t1" value="&lt;b&gt;Bold&lt;/b&gt; &amp;amp; café 日本" style="ellipse;whiteSpace=wrap;html=1;strokeWidth=0.50;opacity=80;fontSize=12.0;rotation=45;" vertex="1" parent="1"><mxGeometry x="10.5" y="20.25" width="120" height="80" as="geometry"/></mxCell>` +
    `<UserObject label="With link" link="https://example.com/a?b=1&amp;c=2" tooltip="tip &quot;quoted&quot;" id="t2"><mxCell style="rounded=1;dashed=1;dashPattern=8 8;" vertex="1" parent="1"><mxGeometry x="300" y="20" width="120" height="60" as="geometry"/></mxCell></UserObject>` +
    `<mxCell id="t3" value="hidden layer" style="text;html=1;align=left;verticalAlign=top;spacingLeft=4;" vertex="1" parent="L2"><mxGeometry x="10" y="200" width="100" height="30" as="geometry"/></mxCell>` +
    `<mxCell id="t4" style="endArrow=classic;html=1;strokeColor=#FF0000;curved=1;" edge="1" parent="1"><mxGeometry width="50" height="50" relative="1" as="geometry"><mxPoint x="50" y="300" as="sourcePoint"/><mxPoint x="250" y="320" as="targetPoint"/></mxGeometry></mxCell>` +
    `<mxCell id="t5" value="ports" style="edgeStyle=orthogonalEdgeStyle;exitX=1;exitY=0.5;exitDx=0;exitDy=0;entryX=0;entryY=0.25;entryDx=0;entryDy=0;" edge="1" parent="1" source="t1" target="t2"><mxGeometry relative="1" as="geometry"><mxPoint x="0.5" y="-10" as="offset"/></mxGeometry></mxCell>` +
    `</root></mxGraphModel>`;
  save('tricky.drawio', file([{ name: 'Tricky', xml }]));
}

// 7. Branch office: the cable-schedule cases. Full link metadata (cable_id out of order and one duplicate,
// length, circuit, notes), an HTML device label, a device with no hostname, an unlabeled device, a link with no metadata.
{
  const v: Vertex[] = [
    { id: 'wan', label: 'hq-wan-rtr', x: 300, y: 40, w: 60, h: 40, style: ROUTER, attrs: { hostname: 'hq-wan-rtr', role: 'wan', mgmt_ip: '10.9.0.1' } },
    { id: 'fw', label: '<b>fw-01</b><br>HA pair', x: 300, y: 180, w: 80, h: 50, style: 'rounded=1;whiteSpace=wrap;html=1;', attrs: { role: 'firewall' } },
    { id: 'sw', label: 'br-sw-1', x: 300, y: 320, w: 60, h: 40, style: SWITCH, attrs: { hostname: 'br-sw-1', role: 'access' } },
    { id: 'ap', label: 'ap-lobby', x: 120, y: 320, w: 60, h: 30, style: HOST },
    { id: 'nas', label: '', x: 480, y: 320, w: 60, h: 30, style: HOST },
  ];
  const e: Edge[] = [
    { id: 'l1', from: 'wan', to: 'fw', style: ORTHO, attrs: { cable_id: 'C-10', link_type: 'fiber', cable: 'os2', port_a: 'xe-0/0/0', port_b: 'ge-0/0/0', length: '35 m', circuit: 'CKT-88231' } },
    { id: 'l2', from: 'fw', to: 'sw', style: ORTHO, attrs: { cable_id: 'C-2', link_type: 'copper', cable: 'cat6a', port_a: 'ge-0/0/1', port_b: 'Gi1/0/48', length: '3 m', notes: 'patch panel 2, port 14' } },
    { id: 'l3', from: 'sw', to: 'ap', style: ORTHO, attrs: { cable_id: 'C-3', link_type: 'copper', cable: 'cat6', port_a: 'Gi1/0/1', port_b: 'eth0', length: '22 m', vlan: '30' } },
    { id: 'l4', from: 'sw', to: 'nas', style: ORTHO, attrs: { cable_id: 'C-3', link_type: 'copper', cable: 'cat6', port_a: 'Gi1/0/2', port_b: 'eth0', notes: 'duplicate ID on purpose' } },
    { id: 'l5', from: 'wan', to: 'sw', style: ORTHO, label: 'backup path' },
  ];
  save('network-branch.drawio', file([{ name: 'Branch', xml: model(v, e) }]));
}

// Perf graph for the libavoid spike: 200 nodes, 300 edges, seeded.
{
  const rand = rng(42);
  const cols = 20;
  const nodes = Array.from({ length: 200 }, (_, i) => ({
    id: `n${i}`,
    x: (i % cols) * 120 + Math.round(rand() * 20),
    y: Math.floor(i / cols) * 120 + Math.round(rand() * 20),
    w: 60,
    h: 40,
  }));
  const seen = new Set<string>();
  const edges: { id: string; from: string; to: string }[] = [];
  while (edges.length < 300) {
    const a = Math.floor(rand() * 200);
    const b = Math.floor(rand() * 200);
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (a === b || seen.has(key)) continue;
    seen.add(key);
    edges.push({ id: `e${edges.length}`, from: `n${a}`, to: `n${b}` });
  }
  writeFileSync(join(perfOut, 'perf-200-300.json'), JSON.stringify({ seed: 42, nodes, edges }, null, 1));
}

console.log('fixtures written to', out);
