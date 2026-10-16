import { systemArchitectureXml } from './systemArchitecture';
import { cloudArchitectureXml } from './cloudArchitecture';
import { apiRequestFlowXml } from './apiRequestFlow';
import { orderFlowchartXml } from './orderFlowchart';
import { realtimeTelemetryXml } from './realtimeTelemetry';
import { etlCsvPipelineXml } from './etlCsvPipeline';
import { eventStreamingXml } from './eventStreaming';

export interface DiagramTemplate {
  id: string;
  title: string;
  description: string;
  /** An `<mxGraphModel>` (one page). */
  modelXml: string;
}

/** Id of the template that is just an empty canvas; picking it is the same as File > New. */
export const BLANK_TEMPLATE_ID = 'blank';

const BLANK_XML = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>';

export const TEMPLATES: readonly DiagramTemplate[] = [
  { id: 'system-architecture', title: 'System architecture', description: 'A three-tier web app: load balancer, web and API tiers, cache and database.', modelXml: systemArchitectureXml },
  { id: 'cloud-architecture', title: 'Cloud architecture', description: 'A serverless pipeline: gateway, functions, queue, storage and a table store.', modelXml: cloudArchitectureXml },
  { id: 'api-request-flow', title: 'API request flow', description: 'One order request travelling through a gateway, auth, services and storage.', modelXml: apiRequestFlowXml },
  { id: 'order-flowchart', title: 'Order flowchart', description: 'Decisions and steps from a new order to delivery, with the exits for stock and payment.', modelXml: orderFlowchartXml },
  { id: 'realtime-telemetry', title: 'Real-time telemetry', description: 'IoT sensors sending UDP datagrams to an ingest service, a time-series store and alerts.', modelXml: realtimeTelemetryXml },
  { id: 'etl-csv-pipeline', title: 'ETL / CSV pipeline', description: 'CSV files validated, cleaned and loaded into a warehouse, with rejects and a schedule.', modelXml: etlCsvPipelineXml },
  { id: 'event-streaming', title: 'Event streaming', description: 'Producers publish to a topic; consumers read it, with a dead-letter queue for failures.', modelXml: eventStreamingXml },
  { id: BLANK_TEMPLATE_ID, title: 'Blank canvas', description: 'An empty page to draw on.', modelXml: BLANK_XML },
];
