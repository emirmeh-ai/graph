/**
 * Set 1: cloud services. Original, vendor-neutral glyphs for the service families every major provider offers
 * (compute, data and storage, networking, security and operations). Not traced from, and not meant to imitate,
 * any AWS, Azure or GCP artwork (docs/decisions/p1-aws-icons.md). Official kits stay a user-imported pack.
 * Lazy: loaded only through loadIcons().
 */
import type { IconCategory, IconDef } from './types';
import { FILL, cylinder, icon } from './kit';

export const CLOUD_ICONS: IconDef[] = [
  // Cloud compute
  icon('autoscale-group', 'Auto-scaling group', 'Cloud compute', ['scale set', 'asg', 'vmss', 'instances', 'elastic', 'autoscaling', 'auto scaling', 'managed instance group', 'mig'],
    `<rect ${FILL} x="5" y="24" width="12" height="12" rx="2"/><rect ${FILL} x="18" y="12" width="12" height="12" rx="2"/><rect ${FILL} x="31" y="24" width="12" height="12" rx="2"/><path d="M8 42h32M12 42l-3-3M36 42l3-3"/>`),
  icon('kubernetes-cluster', 'Container cluster', 'Cloud compute', ['k8s', 'kubernetes', 'aks', 'eks', 'gke', 'orchestrator', 'openshift', 'k3s', 'anthos', 'rancher'],
    `<path ${FILL} d="M24 5l16 6v14c0 9-7 15-16 18C15 40 8 34 8 25V11z"/><circle cx="24" cy="21" r="5"/><path d="M24 16v-5M24 26v6M19.5 18.5l-5-3M28.5 18.5l5-3M19.5 23.5l-5 3M28.5 23.5l5 3"/>`),
  icon('app-service', 'App service', 'Cloud compute', ['paas', 'web app', 'beanstalk', 'app engine', 'hosting', 'pages', 'cloudflare pages', 'amplify', 'static web app', 'heroku', 'vercel', 'netlify'],
    `<rect ${FILL} x="5" y="8" width="38" height="32" rx="3"/><path d="M5 17h38M10 12.5h.01M15 12.5h.01M20 12.5h.01M14 25l-4 4 4 4M34 25l4 4-4 4M27 24l-6 10"/>`),
  icon('batch-job', 'Batch job', 'Cloud compute', ['hpc', 'jobs', 'cron', 'scheduler', 'aws batch', 'azure batch', 'cloud scheduler', 'cronjob'],
    `<rect ${FILL} x="5" y="10" width="22" height="9" rx="2"/><rect ${FILL} x="5" y="24" width="22" height="9" rx="2"/><rect ${FILL} x="5" y="38" width="22" height="5" rx="1.5"/><circle ${FILL} cx="35" cy="28" r="9"/><path d="M35 23v5l3 2"/>`),
  icon('container-registry', 'Container registry', 'Cloud compute', ['ecr', 'acr', 'artifact', 'image repo', 'docker hub', 'harbor', 'artifact registry', 'docker registry'],
    `<path ${FILL} d="M24 5l15 8.5v17L24 39 9 30.5v-17z"/><path d="M9 13.5l15 8.5 15-8.5M24 22v17M4 44h40"/>`),
  icon('gpu-instance', 'GPU instance', 'Cloud compute', ['gpu', 'accelerator', 'ml', 'training', 'vertex ai workbench', 'nvidia', 'ai accelerator'],
    `<rect ${FILL} x="4" y="12" width="40" height="22" rx="3"/><circle cx="19" cy="23" r="6"/><path d="M19 17v12M13 23h12M33 18h5M33 23h5M33 28h5M10 39h28"/>`),

  // Cloud data & storage
  icon('block-volume', 'Block volume', 'Cloud data & storage', ['ebs', 'disk', 'managed disk', 'persistent disk'],
    `<rect ${FILL} x="6" y="12" width="36" height="24" rx="4"/><circle cx="24" cy="24" r="7"/><circle cx="24" cy="24" r="1.5"/><path d="M36 17h.01"/>`),
  icon('file-share', 'File share', 'Cloud data & storage', ['efs', 'nfs', 'smb', 'files', 'fsx'],
    `<path ${FILL} d="M5 12a3 3 0 0 1 3-3h10l4 5h18a3 3 0 0 1 3 3v21a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z"/><path d="M5 20h38M24 26v10M19 31l5-5 5 5"/>`),
  icon('nosql-database', 'NoSQL database', 'Cloud data & storage', ['dynamodb', 'cosmos', 'firestore', 'document', 'key value', 'bigtable', 'cassandra', 'mongodb', 'cosmos db', 'workers kv', 'kv', 'couchbase', 'dynamo'],
    `<rect ${FILL} x="9" y="8" width="30" height="32" rx="2"/><path d="M15 15h8M15 22h18M15 29h12M15 36h18M30 15h3M5 12v24M43 12v24"/>`),
  icon('data-warehouse', 'Data warehouse', 'Cloud data & storage', ['redshift', 'synapse', 'bigquery', 'olap', 'analytics', 'snowflake', 'clickhouse', 'big query', 'athena', 'interactive query', 'trino', 'presto'],
    cylinder(10, 34) + `<path d="M9 22c0 3 6.7 5 15 5s15-2 15-5M16 44v-4M24 44v-7M32 44v-10"/>`),
  icon('data-lake', 'Data lake', 'Cloud data & storage', ['s3 lake', 'adls', 'lakehouse', 'raw data', 's3 data lake', 'delta lake', 'onelake', 'hadoop'],
    `<path ${FILL} d="M4 26c4-4 8-4 12 0s8 4 12 0 8-4 12 0 4 0 4 0v12c0 2-3 4-8 4H12c-5 0-8-2-8-4z"/><path d="M12 14l4 4M24 10l1 6M36 14l-4 4"/>`),
  icon('cache', 'In-memory cache', 'Cloud data & storage', ['redis', 'memcached', 'elasticache', 'fast', 'redis cache', 'azure cache', 'memorystore', 'valkey'],
    `<rect ${FILL} x="7" y="14" width="34" height="20" rx="3"/><path d="M13 14V9M20 14V9M27 14V9M34 14V9M13 34v5M20 34v5M27 34v5M34 34v5M26 19l-5 6h6l-5 6"/>`),
  icon('backup', 'Backup / snapshot', 'Cloud data & storage', ['restore', 'snapshot', 'recovery', 'dr', 'vault', 'aws backup', 'azure backup', 'veeam', 'disaster recovery'],
    `<ellipse ${FILL} cx="22" cy="12" rx="14" ry="5"/><path ${FILL} d="M8 12v18c0 3 6.3 5 14 5"/><path d="M36 12v6"/><circle ${FILL} cx="35" cy="34" r="8"/><path d="M35 30v4h4"/>`),

  // Cloud networking
  icon('virtual-network', 'Virtual network', 'Cloud networking', ['vpc', 'vnet', 'private network', 'network', 'virtual private cloud', 'virtual private network'],
    `<rect ${FILL} x="5" y="7" width="38" height="34" rx="4" stroke-dasharray="4 3"/><circle ${FILL} cx="16" cy="20" r="4"/><circle ${FILL} cx="32" cy="20" r="4"/><circle ${FILL} cx="24" cy="33" r="4"/><path d="M20 20h8M18 23l4 7M30 23l-4 7"/>`),
  icon('subnet', 'Subnet', 'Cloud networking', ['cidr', 'segment', 'az', 'vlan'],
    `<rect ${FILL} x="6" y="6" width="36" height="36" rx="3" stroke-dasharray="4 3"/><rect ${FILL} x="12" y="12" width="10" height="10" rx="1.5"/><rect ${FILL} x="26" y="12" width="10" height="10" rx="1.5"/><rect ${FILL} x="12" y="26" width="10" height="10" rx="1.5"/><rect x="26" y="26" width="10" height="10" rx="1.5"/>`),
  icon('internet-gateway', 'Internet gateway', 'Cloud networking', ['igw', 'egress', 'edge', 'public access'],
    `<path ${FILL} d="M14 22a7 7 0 0 1 .5-14A10 10 0 0 1 33 9a8 8 0 0 1 1 13z"/><path d="M24 22v14M18 30l6 6 6-6M8 42h32"/>`),
  icon('nat-gateway', 'NAT gateway', 'Cloud networking', ['nat', 'snat', 'outbound', 'translation'],
    `<rect ${FILL} x="16" y="14" width="16" height="20" rx="2"/><path d="M4 20h12M10 16l-4 4 4 4M44 28H32M38 24l4 4-4 4"/>`),
  icon('api-gateway', 'API gateway', 'Cloud networking', ['api management', 'apim', 'rest', 'endpoint', 'apigee', 'webhook', 'graphql'],
    `<rect ${FILL} x="15" y="8" width="18" height="32" rx="3"/><path d="M4 16h11M4 24h11M4 32h11M33 16h11M33 24h11M33 32h11M21 19l-3 5 3 5M27 19l3 5-3 5"/>`),
  icon('peering', 'Network peering', 'Cloud networking', ['vpc peering', 'transit', 'interconnect', 'express route', 'direct connect', 'transit gateway', 'expressroute', 'cloud interconnect', 'vpn peering'],
    `<rect ${FILL} x="4" y="14" width="16" height="20" rx="3" stroke-dasharray="3 3"/><rect ${FILL} x="28" y="14" width="16" height="20" rx="3" stroke-dasharray="3 3"/><path d="M20 20h8M24 16l4 4M28 28h-8M24 32l-4-4"/>`),
  icon('private-endpoint', 'Private endpoint', 'Cloud networking', ['private link', 'privatelink', 'psc', 'service endpoint'],
    `<circle ${FILL} cx="14" cy="24" r="8"/><rect ${FILL} x="32" y="14" width="12" height="20" rx="2"/><path d="M22 24h10M14 20v8M10 24h8"/>`),

  // Cloud security & ops
  icon('identity-access', 'Identity & access', 'Cloud security & ops', ['iam', 'entra', 'active directory', 'sso', 'rbac', 'directory', 'cognito', 'entra id', 'azure ad', 'ldap', 'zero trust', 'cloudflare access', 'oauth', 'saml', 'okta', 'keycloak'],
    `<rect ${FILL} x="5" y="9" width="38" height="30" rx="3"/><circle cx="17" cy="21" r="4"/><path d="M10 33c0-4 3-6 7-6s7 2 7 6M29 19h9M29 25h9M29 31h6"/>`),
  icon('key-vault', 'Key vault', 'Cloud security & ops', ['kms', 'secrets', 'hsm', 'keys', 'certificates', 'secrets manager', 'secret manager', 'vault', 'hashicorp vault', 'lock', 'key'],
    `<path ${FILL} d="M24 5l15 5v12c0 10-7 17-15 21C16 39 9 32 9 22V10z"/><circle cx="21" cy="22" r="4"/><path d="M25 22h8M30 22v4M33 22v3"/>`),
  icon('web-app-firewall', 'Web app firewall', 'Cloud security & ops', ['waf', 'ddos', 'shield', 'protection', 'cloud armor', 'azure firewall', 'ddos protection', 'network firewall'],
    `<path ${FILL} d="M24 5l15 5v12c0 10-7 17-15 21C16 39 9 32 9 22V10z"/><path d="M10 20h28M12 28h24M24 10v10M18 20v8M30 20v8M24 28v10"/>`),
  icon('monitoring', 'Monitoring', 'Cloud security & ops', ['metrics', 'cloudwatch', 'monitor', 'alerts', 'dashboard', 'azure monitor', 'prometheus', 'grafana', 'datadog', 'cloud monitoring', 'application insights', 'observability', 'nagios'],
    `<rect ${FILL} x="5" y="8" width="38" height="28" rx="3"/><path d="M10 28l7-8 6 5 7-10 8 6M18 42h12M24 36v6"/>`),
  icon('log-analytics', 'Log analytics', 'Cloud security & ops', ['logs', 'siem', 'audit', 'trail', 'cloudtrail', 'cloud logging', 'elasticsearch', 'splunk', 'loki', 'kibana', 'logstash', 'syslog'],
    `<path ${FILL} d="M10 5h20l8 8v30H10z"/><path d="M30 5v8h8M16 21h16M16 27h10"/><circle cx="31" cy="34" r="5"/><path d="M35 38l4 4"/>`),
  icon('notification', 'Notification', 'Cloud security & ops', ['sns', 'alert', 'pubsub', 'email', 'push', 'mail', 'smtp', 'ses', 'sendgrid', 'notification hub', 'event notification'],
    `<path ${FILL} d="M12 33V22a12 12 0 0 1 24 0v11l3 4H9z"/><path d="M20 41a4 4 0 0 0 8 0M24 10V6"/>`),
  icon('workflow', 'Workflow', 'Cloud security & ops', ['step functions', 'logic apps', 'orchestration', 'pipeline', 'ci cd', 'ansible', 'systems manager', 'azure automation', 'cloud composer', 'airflow', 'cron', 'automation', 'runbook'],
    `<rect ${FILL} x="5" y="8" width="12" height="9" rx="2"/><rect ${FILL} x="31" y="8" width="12" height="9" rx="2"/><rect ${FILL} x="17" y="31" width="14" height="9" rx="2"/><path d="M17 12.5h14M11 17v6h26v-6M24 23v8"/>`),

  // Cloud integration: messaging, streaming and moving data
  icon('event-bus', 'Event bus', 'Cloud integration', ['eventbridge', 'event grid', 'eventarc', 'events', 'routing rules', 'choreography'],
    `<path d="M5 24h38"/><rect ${FILL} x="5" y="6" width="10" height="9" rx="2"/><rect ${FILL} x="19" y="6" width="10" height="9" rx="2"/><rect ${FILL} x="33" y="6" width="10" height="9" rx="2"/><rect ${FILL} x="5" y="33" width="10" height="9" rx="2"/><rect ${FILL} x="19" y="33" width="10" height="9" rx="2"/><rect ${FILL} x="33" y="33" width="10" height="9" rx="2"/><path d="M10 15v9M24 15v9M38 15v9M10 24v9M24 24v9M38 24v9"/>`),
  icon('stream-processing', 'Stream processing', 'Cloud integration', ['kinesis', 'event hubs', 'dataflow', 'kafka streams', 'flink', 'real time', 'telemetry'],
    `<path d="M4 12h24M4 24h38M4 36h24M36 18l6 6-6 6"/><circle ${FILL} cx="32" cy="12" r="3.5"/><circle ${FILL} cx="14" cy="24" r="3.5"/><circle ${FILL} cx="32" cy="36" r="3.5"/>`),
  icon('data-transfer', 'Data transfer', 'Cloud integration', ['snowball', 'migration', 'data box', 'transfer family', 'datasync', 'sftp', 'import export'],
    `<rect ${FILL} x="15" y="12" width="18" height="24" rx="3"/><path d="M4 22h8M8 18l-4 4 4 4M44 28h-8M40 24l4 4-4 4M20 20h8M20 26h8"/>`),

  // Cloud analytics & AI
  icon('data-pipeline', 'Data pipeline', 'Cloud analytics & AI', ['etl', 'elt', 'glue', 'data factory', 'dataflow', 'ingest', 'transform', 'airflow'],
    `<rect ${FILL} x="3" y="17" width="12" height="14" rx="2"/><path d="M15 24h5M34 24h5M36 20l4 4-4 4"/><path ${FILL} d="M20 15h14l-5 8v9l-4 2V23z"/>`),
  icon('analytics-cluster', 'Analytics cluster', 'Cloud analytics & AI', ['emr', 'dataproc', 'databricks', 'spark', 'hadoop', 'big data', 'synapse spark'],
    `<circle ${FILL} cx="24" cy="24" r="7"/><circle ${FILL} cx="8" cy="11" r="4"/><circle ${FILL} cx="40" cy="11" r="4"/><circle ${FILL} cx="8" cy="37" r="4"/><circle ${FILL} cx="40" cy="37" r="4"/><path d="M11 13l9 7M37 13l-9 7M11 35l9-7M37 35l-9-7"/>`),
  icon('ml-platform', 'ML platform', 'Cloud analytics & AI', ['sagemaker', 'vertex ai', 'azure machine learning', 'training', 'inference', 'model', 'neural network', 'ai'],
    `<circle ${FILL} cx="9" cy="13" r="3.5"/><circle ${FILL} cx="9" cy="24" r="3.5"/><circle ${FILL} cx="9" cy="35" r="3.5"/><circle ${FILL} cx="24" cy="18" r="3.5"/><circle ${FILL} cx="24" cy="30" r="3.5"/><circle ${FILL} cx="39" cy="24" r="3.5"/><path d="M12 13l9 5M12 24l9-6M12 24l9 6M12 35l9-5M27 18l9 6M27 30l9-6"/>`),
  icon('search-service', 'Search service', 'Cloud analytics & AI', ['opensearch', 'elasticsearch', 'cognitive search', 'kendra', 'full text', 'solr', 'index'],
    `<rect ${FILL} x="5" y="6" width="24" height="30" rx="3"/><path d="M10 14h14M10 20h10M10 26h8"/><circle ${FILL} cx="31" cy="31" r="8"/><path d="M37 37l7 7"/>`),

  // More cloud security & ops
  icon('ci-cd', 'CI/CD pipeline', 'Cloud security & ops', ['codepipeline', 'cloud build', 'azure devops', 'jenkins', 'github actions', 'gitlab', 'github', 'build', 'deploy', 'release'],
    `<path d="M38 20a14 14 0 0 0-26-5M10 8v7h7M10 28a14 14 0 0 0 26 5M38 40v-7h-7"/><path d="M19 24l4 4 7-8"/>`),
  icon('iac-template', 'Infrastructure as code', 'Cloud security & ops', ['terraform', 'cloudformation', 'arm template', 'bicep', 'deployment manager', 'pulumi', 'opentofu', 'iac', 'template'],
    `<path ${FILL} d="M10 5h20l8 8v30H10z"/><path d="M30 5v8h8M19 24l-4 4 4 4M29 24l4 4-4 4M26 22l-3 12"/>`),
  icon('threat-detection', 'Threat detection', 'Cloud security & ops', ['guardduty', 'sentinel', 'defender', 'security command center', 'siem', 'soc', 'intrusion', 'ids', 'ips', 'radar'],
    `<circle ${FILL} cx="24" cy="24" r="17"/><circle cx="24" cy="24" r="9"/><path d="M24 24l11-9M24 4v5M24 39v5M4 24h5M39 24h5"/><circle ${FILL} cx="34" cy="17" r="2.5"/>`),
  icon('bastion-host', 'Bastion host', 'Cloud security & ops', ['jump box', 'jump host', 'azure bastion', 'iap', 'ssh gateway', 'session manager', 'privileged access'],
    `<rect ${FILL} x="16" y="14" width="20" height="26" rx="2"/><path d="M26 14V8M21 8h10"/><circle cx="26" cy="25" r="3"/><path d="M26 28v6M4 27h12M9 23l-5 4 5 4"/>`),
];

export const CLOUD_CATEGORIES: IconCategory[] = ['Cloud compute', 'Cloud data & storage', 'Cloud networking', 'Cloud security & ops', 'Cloud integration', 'Cloud analytics & AI'];
