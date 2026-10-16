/**
 * Starter icon set. Every icon is original geometry drawn for this project (simple strokes and boxes); nothing is
 * traced or copied from a vendor kit. The cloud-architecture glyphs are deliberately vendor-neutral.
 * AWS/GCP/Azure kits are excluded until their terms are reviewed (docs/decisions/p1-icons.md).
 *
 * This module is only ever loaded with `import()` (see loadIcons), so the artwork stays out of the first bundle.
 * 48x48 viewBox, one stroke style; the mid-tone stroke and translucent fill read on light and dark canvases.
 */
import type { IconCategory, IconDef } from './types';

import { FILL, cylinder, icon } from './kit';

export const ICONS: IconDef[] = [
  icon('router', 'Router', 'Network', ['gateway', 'routing', 'l3', 'bgp', 'ospf', 'mpls', 'sd-wan', 'sdwan', 'eigrp'],
    `<circle ${FILL} cx="24" cy="24" r="17"/><path d="M24 12v24M12 24h24M20 16l4-4 4 4M20 32l4 4 4-4M16 20l-4 4 4 4M32 20l4 4-4 4"/>`, 'router'),
  icon('switch', 'Switch', 'Network', ['l2', 'lan', 'ethernet'],
    `<rect ${FILL} x="5" y="14" width="38" height="20" rx="3"/><path d="M12 21h20M28 17l4 4-4 4M36 28H16M20 24l-4 4 4 4"/>`, 'switch'),
  icon('firewall', 'Firewall', 'Security', ['security', 'acl', 'filter', 'palo alto', 'fortinet', 'pfsense', 'security group', 'nsg', 'network security group', 'ngfw'],
    `<rect ${FILL} x="6" y="9" width="36" height="30" rx="2"/><path d="M6 19h36M6 29h36M18 9v10M30 9v10M12 19v10M24 19v10M36 19v10M18 29v10M30 29v10"/>`, 'firewall'),
  icon('server', 'Server', 'Compute & storage', ['rack', 'host', 'vm', 'dhcp', 'ntp', 'radius', 'ldap server', 'syslog server', 'web server', 'application server'],
    `<rect ${FILL} x="9" y="6" width="30" height="10" rx="2"/><rect ${FILL} x="9" y="19" width="30" height="10" rx="2"/><rect ${FILL} x="9" y="32" width="30" height="10" rx="2"/><path d="M14 11h.01M14 24h.01M14 37h.01M23 11h11M23 24h11M23 37h11"/>`, 'server'),
  icon('workstation', 'Workstation', 'Endpoints', ['pc', 'desktop', 'computer', 'browser', 'web client', 'terminal'],
    `<rect ${FILL} x="6" y="7" width="36" height="25" rx="2"/><path d="M24 32v7M15 41h18"/>`, 'workstation'),
  icon('laptop', 'Laptop', 'Endpoints', ['notebook', 'computer', 'client'],
    `<rect ${FILL} x="10" y="10" width="28" height="20" rx="2"/><path d="M4 35h40l-3 4H7z"/>`, 'workstation'),
  icon('access-point', 'Access point', 'Network', ['wifi', 'wireless', 'wlan', 'ap', 'wifi 6', 'ssid', 'wlan access point'],
    `<rect ${FILL} x="8" y="30" width="32" height="10" rx="3"/><path d="M24 30v-5M15 21a13 13 0 0 1 18 0M10 15a20 20 0 0 1 28 0M20 26a6 6 0 0 1 8 0"/>`),
  icon('load-balancer', 'Load balancer', 'Network', ['lb', 'adc', 'balancer', 'elb', 'alb', 'nlb', 'application gateway', 'front door', 'cloud load balancing', 'nginx', 'haproxy', 'envoy', 'istio', 'proxy', 'reverse proxy', 'service mesh', 'traefik'],
    `<circle ${FILL} cx="9" cy="24" r="4"/><rect ${FILL} x="32" y="7" width="9" height="8" rx="1.5"/><rect ${FILL} x="32" y="20" width="9" height="8" rx="1.5"/><rect ${FILL} x="32" y="33" width="9" height="8" rx="1.5"/><path d="M13 24h6l6-13h7M19 24h13M19 24l6 13h7"/>`),
  icon('database', 'Database', 'Compute & storage', ['db', 'sql', 'data', 'rds', 'aurora', 'cloud sql', 'azure sql', 'sql database', 'spanner', 'postgres', 'postgresql', 'mysql', 'mariadb', 'oracle', 'sql server', 'sqlite', 'd1', 'cloudflare d1'], cylinder(12, 34) + '<path d="M9 23c0 3 6.7 5 15 5s15-2 15-5"/>'),
  icon('storage', 'Storage array', 'Compute & storage', ['disk', 'san', 'nas', 'array'],
    `<rect ${FILL} x="6" y="8" width="36" height="32" rx="3"/><path d="M6 19h36M6 30h36M13 13.5h.01M13 24.5h.01M13 35h.01M20 13.5h16M20 24.5h16M20 35h16"/>`),
  icon('internet', 'Internet', 'Network', ['cloud', 'wan', 'public', 'www', 'public internet', 'saas'],
    `<path ${FILL} d="M13 36a8 8 0 0 1-.6-16A11 11 0 0 1 33.6 17 9.5 9.5 0 0 1 35 36z"/>`, 'cloud'),
  icon('vpn-gateway', 'VPN gateway', 'Security', ['tunnel', 'ipsec', 'vpn', 'cloudflare tunnel', 'wireguard', 'openvpn', 'site to site'],
    `<path ${FILL} d="M24 5l15 5v12c0 10-7 17-15 21C16 39 9 32 9 22V10z"/><rect x="18" y="22" width="12" height="9" rx="1.5"/><path d="M20.5 22v-3.5a3.5 3.5 0 0 1 7 0V22"/>`),
  icon('printer', 'Printer', 'Endpoints', ['print', 'mfp'],
    `<path ${FILL} d="M13 17V7h22v10"/><rect ${FILL} x="6" y="17" width="36" height="16" rx="3"/><rect ${FILL} x="13" y="27" width="22" height="14" rx="1"/><path d="M36 22h.01"/>`),
  icon('ip-phone', 'IP phone', 'Endpoints', ['voip', 'telephone', 'sip'],
    `<path ${FILL} d="M8 20 12 9h24l4 11v17a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3z"/><rect x="17" y="14" width="14" height="7" rx="1"/><path d="M17 28h.01M24 28h.01M31 28h.01M17 34h.01M24 34h.01M31 34h.01"/>`),

  icon('compute', 'Compute instance', 'Cloud architecture', ['vm', 'cpu', 'instance', 'chip', 'ec2', 'virtual machine', 'azure vm', 'compute engine', 'gce', 'droplet'],
    `<rect ${FILL} x="12" y="12" width="24" height="24" rx="2"/><rect x="19" y="19" width="10" height="10" rx="1"/><path d="M18 12V6M24 12V6M30 12V6M18 42v-6M24 42v-6M30 42v-6M12 18H6M12 24H6M12 30H6M42 18h-6M42 24h-6M42 30h-6"/>`, 'server'),
  icon('function', 'Function', 'Cloud architecture', ['serverless', 'faas', 'code', 'lambda', 'azure functions', 'cloud functions', 'cloud run functions', 'workers', 'cloudflare workers', 'edge function'],
    `<rect ${FILL} x="5" y="8" width="38" height="32" rx="4"/><path d="M19 15c-4 0-4 3-4 5s-1 4-3 4c2 0 3 2 3 4s0 5 4 5M29 15c4 0 4 3 4 5s1 4 3 4c-2 0-3 2-3 4s0 5-4 5"/>`),
  icon('container', 'Container', 'Cloud architecture', ['docker', 'pod', 'kubernetes', 'cube', 'fargate', 'cloud run', 'aci', 'container instance', 'microservice', 'ecs', 'podman'],
    `<path ${FILL} d="M24 5l16 9v20L24 43 8 34V14z"/><path d="M8 14l16 9 16-9M24 23v20"/>`),
  icon('object-storage', 'Object storage', 'Cloud architecture', ['bucket', 'blob', 's3', 'blob storage', 'cloud storage', 'gcs', 'r2', 'cloudflare r2'],
    `<ellipse ${FILL} cx="24" cy="12" rx="15" ry="5"/><path ${FILL} d="M9 12l4 27c0 2 5 4 11 4s11-2 11-4l4-27"/><path d="M12 21c3 2 8 3 12 3s9-1 12-3"/>`),
  icon('queue', 'Message queue', 'Cloud architecture', ['messaging', 'bus', 'stream', 'topic', 'sqs', 'service bus', 'event hub', 'kinesis', 'kafka', 'rabbitmq', 'pub/sub', 'pubsub', 'mq', 'amqp', 'nats'],
    `<rect ${FILL} x="5" y="17" width="10" height="14" rx="2"/><rect ${FILL} x="19" y="17" width="10" height="14" rx="2"/><rect ${FILL} x="33" y="17" width="10" height="14" rx="2"/><path d="M10 12h28M34 8l4 4-4 4M10 36h28"/>`),
  icon('cdn', 'CDN', 'Cloud architecture', ['edge', 'cache', 'delivery', 'cloudfront', 'azure cdn', 'cloud cdn', 'cloudflare', 'akamai', 'fastly'],
    `<circle ${FILL} cx="24" cy="24" r="14"/><path d="M10 24h28M24 10c-6 6-6 22 0 28M24 10c6 6 6 22 0 28"/><circle ${FILL} cx="8" cy="8" r="3"/><circle ${FILL} cx="40" cy="8" r="3"/><circle ${FILL} cx="8" cy="40" r="3"/><circle ${FILL} cx="40" cy="40" r="3"/>`),
  icon('dns', 'DNS', 'Cloud architecture', ['name', 'resolver', 'domain', 'route 53', 'route53', 'cloud dns', 'azure dns', 'bind', 'coredns', 'consul', 'service discovery', 'service registry'],
    `<rect ${FILL} x="17" y="5" width="14" height="10" rx="2"/><rect ${FILL} x="4" y="33" width="14" height="10" rx="2"/><rect ${FILL} x="30" y="33" width="14" height="10" rx="2"/><path d="M24 15v9M11 33v-9h26v9"/>`),
  icon('user', 'User', 'Endpoints', ['person', 'client', 'actor', 'customer', 'end user', 'admin'],
    `<circle ${FILL} cx="24" cy="15" r="8"/><path ${FILL} d="M8 41c0-9 7-15 16-15s16 6 16 15z"/>`),
];

export const CATEGORIES: IconCategory[] = ['Network', 'Security', 'Compute & storage', 'Endpoints', 'Cloud architecture'];
