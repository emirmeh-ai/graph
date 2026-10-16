/**
 * Set 2: datacenter, edge/IoT, endpoints and telecom. Original, vendor-neutral glyphs for the physical and
 * on-premises side that the cloud set and the starter set leave out. Lazy: loaded only through loadIcons().
 */
import type { IconCategory, IconDef } from './types';
import { FILL, icon } from './kit';

export const INFRA_ICONS: IconDef[] = [
  // Datacenter
  icon('rack', 'Rack', 'Datacenter', ['cabinet', '19 inch', 'enclosure', 'datacenter'],
    `<rect ${FILL} x="9" y="4" width="30" height="40" rx="2"/><path d="M9 13h30M9 22h30M9 31h30M14 8.5h.01M14 17.5h.01M14 26.5h.01M14 37.5h.01M21 8.5h12M21 17.5h12M21 26.5h12M21 37.5h12"/>`),
  icon('blade-chassis', 'Blade chassis', 'Datacenter', ['blade', 'enclosure', 'hyperconverged', 'cluster node'],
    `<rect ${FILL} x="4" y="10" width="40" height="28" rx="2"/><path d="M11 14v20M17 14v20M23 14v20M29 14v20M35 14v20M40 18h.01M40 24h.01"/>`, 'server'),
  icon('hypervisor', 'Hypervisor host', 'Datacenter', ['vmware', 'esxi', 'kvm', 'hyper-v', 'virtualization'],
    `<rect ${FILL} x="5" y="30" width="38" height="12" rx="2"/><rect ${FILL} x="7" y="8" width="11" height="16" rx="1.5"/><rect ${FILL} x="18.5" y="8" width="11" height="16" rx="1.5"/><rect ${FILL} x="30" y="8" width="11" height="16" rx="1.5"/><path d="M12 36h.01M20 36h14"/>`, 'server'),
  icon('san-switch', 'SAN switch', 'Datacenter', ['fibre channel', 'fc', 'fabric', 'storage network'],
    `<rect ${FILL} x="4" y="15" width="40" height="18" rx="3"/><path d="M11 21v6M17 21v6M23 21v6M29 21v6M35 21v6M11 33v5M23 33v5M35 33v5"/>`, 'switch'),
  icon('tape-library', 'Tape library', 'Datacenter', ['lto', 'tape', 'archive', 'cold storage'],
    `<rect ${FILL} x="5" y="6" width="38" height="36" rx="3"/><path d="M5 18h38M12 12h24M16 35h16"/><circle cx="16" cy="30" r="4"/><circle cx="32" cy="30" r="4"/>`),
  icon('ups', 'UPS', 'Datacenter', ['battery', 'power', 'backup power', 'uninterruptible'],
    `<rect ${FILL} x="5" y="12" width="38" height="24" rx="3"/><path d="M26 17l-6 8h8l-6 8M37 20v8"/>`),
  icon('pdu', 'Power distribution', 'Datacenter', ['pdu', 'power strip', 'outlet', 'rail'],
    `<rect ${FILL} x="4" y="16" width="40" height="16" rx="3"/><path d="M12 22v4M20 22v4M28 22v4M36 22v4M24 16v-6M24 32v6"/>`),
  icon('patch-panel', 'Patch panel', 'Datacenter', ['cabling', 'rj45', 'structured cabling', 'cross connect'],
    `<rect ${FILL} x="3" y="14" width="42" height="20" rx="2"/><rect x="7" y="18" width="5" height="5" rx="0.5"/><rect x="14" y="18" width="5" height="5" rx="0.5"/><rect x="21" y="18" width="5" height="5" rx="0.5"/><rect x="28" y="18" width="5" height="5" rx="0.5"/><rect x="35" y="18" width="5" height="5" rx="0.5"/><path d="M9.5 29h.01M16.5 29h.01M23.5 29h.01M30.5 29h.01M37.5 29h.01"/>`),
  icon('wireless-controller', 'Wireless controller', 'Datacenter', ['wlc', 'wifi controller', 'management'],
    `<rect ${FILL} x="5" y="28" width="38" height="12" rx="3"/><path d="M12 34h.01M24 28v-5M17 18a10 10 0 0 1 14 0M11 12a18 18 0 0 1 26 0"/>`, 'switch'),

  // Edge & IoT
  icon('iot-gateway', 'IoT gateway', 'Edge & IoT', ['edge gateway', 'protocol converter', 'mqtt', 'field gateway', 'iot hub', 'iot core', 'greengrass', 'mqtt broker'],
    `<rect ${FILL} x="14" y="17" width="20" height="14" rx="2"/><path d="M19 24h.01M24 24h.01M8 24h6M34 24h6M10 18l-6 6 6 6M38 18l6 6-6 6"/>`),
  icon('sensor', 'Sensor', 'Edge & IoT', ['iot', 'telemetry', 'probe', 'thermometer', 'detector'],
    `<circle ${FILL} cx="24" cy="26" r="9"/><circle cx="24" cy="26" r="2"/><path d="M12 14a17 17 0 0 1 8-6M36 14a17 17 0 0 0-8-6M24 35v7"/>`),
  icon('plc', 'PLC / controller', 'Edge & IoT', ['ot', 'scada', 'industrial', 'automation', 'rtu'],
    `<rect ${FILL} x="8" y="6" width="32" height="36" rx="2"/><rect x="13" y="11" width="22" height="10" rx="1"/><path d="M14 28h.01M20 28h.01M26 28h.01M32 28h.01M14 34h20"/>`),
  icon('camera', 'IP camera', 'Edge & IoT', ['cctv', 'surveillance', 'video', 'security camera'],
    `<rect ${FILL} x="5" y="12" width="30" height="18" rx="3"/><path d="M35 18l9-4v16l-9-4M16 36h16M24 30v6"/><circle cx="20" cy="21" r="4"/>`),
  icon('badge-reader', 'Access reader', 'Edge & IoT', ['rfid', 'door', 'badge', 'physical access', 'nfc'],
    `<rect ${FILL} x="12" y="5" width="24" height="38" rx="4"/><path d="M19 17a7 7 0 0 1 10 0M16 13a12 12 0 0 1 16 0M21 22a3 3 0 0 1 6 0M24 34h.01"/>`),
  icon('smart-display', 'Display / signage', 'Edge & IoT', ['digital signage', 'tv', 'monitor', 'video wall'],
    `<rect ${FILL} x="4" y="8" width="40" height="26" rx="2"/><path d="M24 34v6M16 40h16M10 15h12M10 21h8M28 28l4-6 4 4 4-6"/>`),

  // Endpoints & telecom
  icon('smartphone', 'Smartphone', 'Endpoints & telecom', ['mobile', 'phone', 'ios', 'android', 'byod'],
    `<rect ${FILL} x="14" y="4" width="20" height="40" rx="4"/><path d="M21 9h6M24 38h.01"/>`, 'workstation'),
  icon('tablet', 'Tablet', 'Endpoints & telecom', ['ipad', 'handheld', 'mobile'],
    `<rect ${FILL} x="8" y="6" width="32" height="36" rx="4"/><path d="M24 36h.01"/>`, 'workstation'),
  icon('thin-client', 'Thin client', 'Endpoints & telecom', ['vdi', 'terminal', 'zero client', 'kiosk'],
    `<rect ${FILL} x="6" y="6" width="36" height="24" rx="2"/><path d="M24 30v4"/><rect ${FILL} x="14" y="34" width="20" height="8" rx="2"/><path d="M19 38h.01"/>`, 'workstation'),
  icon('pos-terminal', 'POS terminal', 'Endpoints & telecom', ['point of sale', 'payment', 'card reader', 'till'],
    `<rect ${FILL} x="10" y="4" width="28" height="18" rx="2"/><path d="M15 9h18M15 14h8"/><path ${FILL} d="M7 26h34l-3 16H10z"/><path d="M14 31h.01M20 31h.01M26 31h.01M32 31h.01M15 36h.01M21 36h.01M27 36h.01M33 36h.01"/>`),
  icon('modem', 'Modem / ONT', 'Endpoints & telecom', ['dsl', 'cable', 'fibre', 'ont', 'cpe', 'isp'],
    `<rect ${FILL} x="6" y="24" width="36" height="16" rx="3"/><path d="M13 32h.01M19 32h.01M25 32h.01M36 32h.01M24 24v-6M17 12a10 10 0 0 1 14 0"/>`),
  icon('cell-tower', 'Cell tower', 'Endpoints & telecom', ['5g', 'lte', 'base station', 'antenna', 'radio', 'mobile network'],
    `<path ${FILL} d="M24 20L14 43h20z"/><path d="M18 34h12M16 38h16M16 12a11 11 0 0 0 0 10M32 12a11 11 0 0 1 0 10M10 8a18 18 0 0 0 0 18M38 8a18 18 0 0 1 0 18"/><circle cx="24" cy="14" r="2"/>`),
  icon('satellite', 'Satellite link', 'Endpoints & telecom', ['vsat', 'starlink', 'leo', 'dish', 'uplink'],
    `<rect ${FILL} x="19" y="19" width="10" height="10" rx="2" transform="rotate(45 24 24)"/><rect ${FILL} x="4" y="8" width="12" height="8" rx="1" transform="rotate(45 10 12)"/><rect ${FILL} x="32" y="32" width="12" height="8" rx="1" transform="rotate(45 38 36)"/><path d="M27 33a8 8 0 0 0 8-8M27 40a15 15 0 0 0 13-15"/>`),
  icon('voice-gateway', 'Voice gateway', 'Endpoints & telecom', ['pbx', 'sbc', 'sip trunk', 'voip', 'pstn', 'fxo'],
    `<rect ${FILL} x="5" y="33" width="38" height="9" rx="3"/><path d="M12 37.5h.01M18 37.5h.01"/><path ${FILL} d="M12 6h6l2 6-3 2c1.5 3 3.500 5 6.500 6.500l2-3 6 2v6c0 2-2 3-4 3C20 28.500 9 19 9 9c0-2 1-3 3-3z"/><path d="M30 8a8 8 0 0 1 6 6M30 3a13 13 0 0 1 11 11"/>`),
];

export const INFRA_CATEGORIES: IconCategory[] = ['Datacenter', 'Edge & IoT', 'Endpoints & telecom'];
