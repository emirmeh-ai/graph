/**
 * Resource type to a neutral built-in icon (`icons/library.ts`) plus a provider service key (`aws:ec2`).
 * Deliberately independent of imported icon packs: the artwork is the app's own vendor-neutral set.
 * Unknown types get no icon (a plain box) and a service key from the type name.
 */

export interface TypeInfo {
  /** Built-in icon id, when a neutral glyph fits. */
  icon?: string;
  /** `provider:service`, for example `aws:ec2`. */
  service: string;
}

/** Longest matching prefix wins. Exact type names are just prefixes that match themselves. */
const RULES: [prefix: string, icon: string | undefined, service: string][] = [
  // AWS
  ['aws_instance', 'compute', 'aws:ec2'],
  ['aws_launch', 'compute', 'aws:ec2'],
  ['aws_autoscaling', 'compute', 'aws:autoscaling'],
  ['aws_spot', 'compute', 'aws:ec2'],
  ['aws_ebs', 'storage', 'aws:ebs'],
  ['aws_efs', 'storage', 'aws:efs'],
  ['aws_s3', 'object-storage', 'aws:s3'],
  ['aws_db_', 'database', 'aws:rds'],
  ['aws_rds', 'database', 'aws:rds'],
  ['aws_dynamodb', 'database', 'aws:dynamodb'],
  ['aws_elasticache', 'database', 'aws:elasticache'],
  ['aws_lambda', 'function', 'aws:lambda'],
  ['aws_lb', 'load-balancer', 'aws:elb'],
  ['aws_alb', 'load-balancer', 'aws:elb'],
  ['aws_elb', 'load-balancer', 'aws:elb'],
  ['aws_security_group', 'firewall', 'aws:vpc'],
  ['aws_network_acl', 'firewall', 'aws:vpc'],
  ['aws_wafv2', 'firewall', 'aws:waf'],
  ['aws_internet_gateway', 'internet', 'aws:vpc'],
  ['aws_nat_gateway', 'router', 'aws:vpc'],
  ['aws_route_table', 'router', 'aws:vpc'],
  ['aws_route', 'router', 'aws:vpc'],
  ['aws_vpn', 'vpn-gateway', 'aws:vpn'],
  ['aws_customer_gateway', 'vpn-gateway', 'aws:vpn'],
  ['aws_route53', 'dns', 'aws:route53'],
  ['aws_cloudfront', 'cdn', 'aws:cloudfront'],
  ['aws_sqs', 'queue', 'aws:sqs'],
  ['aws_sns', 'queue', 'aws:sns'],
  ['aws_kinesis', 'queue', 'aws:kinesis'],
  ['aws_eks', 'container', 'aws:eks'],
  ['aws_ecs', 'container', 'aws:ecs'],
  ['aws_ecr', 'container', 'aws:ecr'],
  ['aws_iam_user', 'user', 'aws:iam'],
  ['aws_network_interface', undefined, 'aws:ec2'],
  ['aws_eip', undefined, 'aws:ec2'],
  // Azure
  ['azurerm_linux_virtual_machine', 'compute', 'azure:compute'],
  ['azurerm_windows_virtual_machine', 'compute', 'azure:compute'],
  ['azurerm_virtual_machine', 'compute', 'azure:compute'],
  ['azurerm_linux_virtual_machine_scale_set', 'compute', 'azure:compute'],
  ['azurerm_windows_virtual_machine_scale_set', 'compute', 'azure:compute'],
  ['azurerm_managed_disk', 'storage', 'azure:compute'],
  ['azurerm_storage', 'object-storage', 'azure:storage'],
  ['azurerm_mssql', 'database', 'azure:sql'],
  ['azurerm_sql', 'database', 'azure:sql'],
  ['azurerm_postgresql', 'database', 'azure:postgresql'],
  ['azurerm_mysql', 'database', 'azure:mysql'],
  ['azurerm_cosmosdb', 'database', 'azure:cosmosdb'],
  ['azurerm_redis', 'database', 'azure:redis'],
  ['azurerm_linux_function_app', 'function', 'azure:functions'],
  ['azurerm_windows_function_app', 'function', 'azure:functions'],
  ['azurerm_function_app', 'function', 'azure:functions'],
  ['azurerm_lb', 'load-balancer', 'azure:lb'],
  ['azurerm_application_gateway', 'load-balancer', 'azure:appgw'],
  ['azurerm_network_security_group', 'firewall', 'azure:network'],
  ['azurerm_firewall', 'firewall', 'azure:firewall'],
  ['azurerm_virtual_network_gateway', 'vpn-gateway', 'azure:network'],
  ['azurerm_local_network_gateway', 'vpn-gateway', 'azure:network'],
  ['azurerm_nat_gateway', 'router', 'azure:network'],
  ['azurerm_route', 'router', 'azure:network'],
  ['azurerm_dns', 'dns', 'azure:dns'],
  ['azurerm_private_dns', 'dns', 'azure:dns'],
  ['azurerm_cdn', 'cdn', 'azure:cdn'],
  ['azurerm_frontdoor', 'cdn', 'azure:frontdoor'],
  ['azurerm_servicebus', 'queue', 'azure:servicebus'],
  ['azurerm_eventhub', 'queue', 'azure:eventhub'],
  ['azurerm_kubernetes', 'container', 'azure:aks'],
  ['azurerm_container', 'container', 'azure:containers'],
  ['azurerm_user_assigned_identity', 'user', 'azure:identity'],
  ['azurerm_network_interface', undefined, 'azure:network'],
  // Google
  ['google_compute_instance', 'compute', 'gcp:compute'],
  ['google_compute_disk', 'storage', 'gcp:compute'],
  ['google_compute_firewall', 'firewall', 'gcp:vpc'],
  ['google_compute_router', 'router', 'gcp:vpc'],
  ['google_compute_forwarding_rule', 'load-balancer', 'gcp:lb'],
  ['google_compute_backend', 'load-balancer', 'gcp:lb'],
  ['google_compute_url_map', 'load-balancer', 'gcp:lb'],
  ['google_compute_target', 'load-balancer', 'gcp:lb'],
  ['google_compute_vpn', 'vpn-gateway', 'gcp:vpn'],
  ['google_compute_ha_vpn', 'vpn-gateway', 'gcp:vpn'],
  ['google_storage', 'object-storage', 'gcp:storage'],
  ['google_sql', 'database', 'gcp:sql'],
  ['google_spanner', 'database', 'gcp:spanner'],
  ['google_bigtable', 'database', 'gcp:bigtable'],
  ['google_redis', 'database', 'gcp:redis'],
  ['google_cloudfunctions', 'function', 'gcp:functions'],
  ['google_cloud_run', 'container', 'gcp:run'],
  ['google_container', 'container', 'gcp:gke'],
  ['google_pubsub', 'queue', 'gcp:pubsub'],
  ['google_dns', 'dns', 'gcp:dns'],
  ['google_service_account', 'user', 'gcp:iam'],
];

const SORTED = [...RULES].sort((a, b) => b[0].length - a[0].length);

const PROVIDERS: [prefix: string, key: string][] = [
  ['aws_', 'aws'],
  ['azurerm_', 'azure'],
  ['azapi_', 'azure'],
  ['azuread_', 'azure'],
  ['google_', 'gcp'],
];

export function providerOf(type: string): string {
  for (const [p, k] of PROVIDERS) if (type.startsWith(p)) return k;
  const i = type.indexOf('_');
  return (i > 0 ? type.slice(0, i) : type).toLowerCase();
}

export function typeInfo(type: string): TypeInfo {
  for (const [p, icon, service] of SORTED) if (type.startsWith(p)) return { ...(icon ? { icon } : {}), service };
  const prov = providerOf(type);
  const pre = PROVIDERS.find(([p]) => type.startsWith(p))?.[0] ?? (type.includes('_') ? type.slice(0, type.indexOf('_') + 1) : '');
  const service = type.slice(pre.length).split('_')[0] || 'other';
  return { service: `${prov}:${service}` };
}

/**
 * Types drawn as a group (a frame with the resources inside) rather than a node, with a nesting level:
 * a resource lives in the container of the highest level it refers to; a container lives in a lower-level one.
 */
const CONTAINER_LEVELS = new Map<string, number>([
  ['aws_vpc', 1],
  ['aws_subnet', 2],
  ['azurerm_resource_group', 1],
  ['azurerm_virtual_network', 2],
  ['azurerm_subnet', 3],
  ['google_compute_network', 1],
  ['google_compute_subnetwork', 2],
]);

export const containerLevel = (type: string): number | undefined => CONTAINER_LEVELS.get(type);
