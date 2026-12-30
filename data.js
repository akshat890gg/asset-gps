/**
 * AssetGPS — Seeded Offline MRO Inventory Dataset
 * Mirrors SQLite WAL tables: locations, parts, scan_logs, discrepancies, system_meta
 */
(function (global) {
  'use strict';

  function makeTechSvg(title, spec, accentHex, code, drawBody) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480">
      <defs>
        <pattern id="g" width="32" height="32" patternUnits="userSpaceOnUse">
          <path d="M32 0H0V32" fill="none" stroke="#E0E4DD" stroke-width="1"/>
        </pattern>
      </defs>
      <rect width="640" height="480" fill="#ECEFE9"/>
      <rect width="640" height="480" fill="url(#g)"/>
      <rect x="28" y="28" width="584" height="424" rx="12" fill="#FFFFFF" stroke="#C8CEC4" stroke-width="2"/>
      <rect x="28" y="28" width="584" height="52" rx="12" fill="${accentHex}"/>
      <rect x="28" y="64" width="584" height="16" fill="${accentHex}"/>
      <text x="52" y="61" font-family="system-ui,sans-serif" font-size="18" font-weight="700" fill="#FFFFFF" letter-spacing="0.5">${code}</text>
      <text x="588" y="61" text-anchor="end" font-family="ui-monospace,monospace" font-size="14" fill="rgba(255,255,255,0.9)">STOREROOM REF • CAD PREVIEW</text>
      <g transform="translate(0, 12)">${drawBody}</g>
      <line x1="52" y1="382" x2="588" y2="382" stroke="#D9DDD6" stroke-width="1.5"/>
      <text x="52" y="410" font-family="system-ui,sans-serif" font-size="20" font-weight="700" fill="#141916">${title}</text>
      <text x="52" y="434" font-family="ui-monospace,monospace" font-size="14" fill="#57605A">${spec}</text>
    </svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  const SVG_ORING = makeTechSvg(
    'Nitrile O-Ring Seal Kit (NBR 70)',
    'Ø12–Ø52 mm • Oil & Hydraulic Resistant • 240-pc Assorted Tray',
    '#B83227',
    'BIN-D02-01  •  SEAL KIT',
    `<rect x="140" y="106" width="360" height="240" rx="14" fill="#D63B30" stroke="#99231B" stroke-width="4"/>
     <rect x="160" y="126" width="320" height="200" rx="8" fill="#F8F9F7"/>
     <line x1="266" y1="126" x2="266" y2="326" stroke="#D63B30" stroke-width="5"/>
     <line x1="373" y1="126" x2="373" y2="326" stroke="#D63B30" stroke-width="5"/>
     <line x1="160" y1="226" x2="480" y2="226" stroke="#D63B30" stroke-width="5"/>
     <circle cx="213" cy="176" r="28" fill="none" stroke="#1E2320" stroke-width="11"/>
     <circle cx="320" cy="176" r="22" fill="none" stroke="#1E2320" stroke-width="9"/>
     <circle cx="426" cy="176" r="16" fill="none" stroke="#1E2320" stroke-width="8"/>
     <circle cx="213" cy="276" r="32" fill="none" stroke="#1E2320" stroke-width="8"/>
     <circle cx="320" cy="276" r="26" fill="none" stroke="#1E2320" stroke-width="10"/>
     <circle cx="426" cy="276" r="18" fill="none" stroke="#2D332F" stroke-width="6"/>`
  );

  const SVG_BOLTS = makeTechSvg(
    'HT Hex Socket Cap Bolts M10×40',
    'Grade 12.9 Black Oxide • DIN 912 • Torque 72 Nm',
    '#34495E',
    'BIN-A02-04  •  FASTENERS',
    `<g fill="#2C3539" stroke="#111517" stroke-width="3">
       <rect x="170" y="135" width="44" height="54" rx="5"/>
       <rect x="180" y="189" width="24" height="145" rx="3"/>
       <rect x="260" y="135" width="44" height="54" rx="5"/>
       <rect x="270" y="189" width="24" height="145" rx="3"/>
       <rect x="350" y="135" width="44" height="54" rx="5"/>
       <rect x="360" y="189" width="24" height="145" rx="3"/>
       <rect x="440" y="135" width="44" height="54" rx="5"/>
       <rect x="450" y="189" width="24" height="145" rx="3"/>
     </g>
     <g stroke="#7A868E" stroke-width="2">
       <path d="M180 230h24M180 244h24M180 258h24M180 272h24M180 286h24M180 300h24M180 314h24"/>
       <path d="M270 230h24M270 244h24M270 258h24M270 272h24M270 286h24M270 300h24M270 314h24"/>
       <path d="M360 230h24M360 244h24M360 258h24M360 272h24M360 286h24M360 300h24M360 314h24"/>
       <path d="M450 230h24M450 244h24M450 258h24M450 272h24M450 286h24M450 300h24M450 314h24"/>
     </g>`
  );

  const SVG_RELAY = makeTechSvg(
    '24VDC Industrial Relay Module (8-Pin)',
    'SPDT/DPDT 10A • DIN Rail Socket • LED Coil Indicator',
    '#1D5B79',
    'BIN-C01-03  •  SWITCHGEAR',
    `<rect x="210" y="110" width="220" height="225" rx="10" fill="#DDE4E8" stroke="#2C3E50" stroke-width="4"/>
     <rect x="235" y="132" width="170" height="106" rx="6" fill="#2980B9" opacity="0.82" stroke="#1B4F72" stroke-width="3"/>
     <rect x="260" y="152" width="60" height="58" rx="4" fill="#F1C40F"/>
     <rect x="335" y="158" width="44" height="44" rx="4" fill="#BDC3C7" stroke="#2C3E50" stroke-width="2"/>
     <circle cx="384" cy="146" r="6" fill="#2ECC71"/>
     <g fill="#5D6D7E"><circle cx="246" cy="272" r="10"/><circle cx="288" cy="272" r="10"/><circle cx="352" cy="272" r="10"/><circle cx="394" cy="272" r="10"/><circle cx="246" cy="308" r="10"/><circle cx="288" cy="308" r="10"/><circle cx="352" cy="308" r="10"/><circle cx="394" cy="308" r="10"/></g>`
  );

  const SVG_FITTING = makeTechSvg(
    'Push-in Air Fitting PC8-02 (Brass)',
    '8 mm OD Tube × 1/4" BSP Male • Max 10 Bar • Pneumatic',
    '#B86B00',
    'BIN-B01-04  •  PNEUMATICS',
    `<rect x="195" y="182" width="90" height="84" rx="6" fill="#D4AC0D" stroke="#7D6608" stroke-width="3"/>
     <rect x="285" y="170" width="70" height="108" rx="4" fill="#B7950B" stroke="#7D6608" stroke-width="3"/>
     <rect x="355" y="188" width="82" height="72" rx="6" fill="#2E86C1" stroke="#1B4F72" stroke-width="3"/>
     <rect x="437" y="178" width="22" height="92" rx="4" fill="#1F618D"/>
     <path d="M210 182v84M228 182v84M246 182v84M264 182v84" stroke="#7D6608" stroke-width="2.5"/>`
  );

  const SVG_CONTACTOR = makeTechSvg(
    '3-Pole Power Contactor LC1D18',
    '18A AC-3 • 230VAC Coil • 1NO + 1NC Auxiliary Contacts',
    '#2E4053',
    'BIN-C02-02  •  CONTROL PANEL',
    `<rect x="200" y="108" width="240" height="232" rx="10" fill="#2C3E50" stroke="#17202A" stroke-width="4"/>
     <rect x="224" y="128" width="192" height="36" rx="4" fill="#34495E"/>
     <rect x="224" y="284" width="192" height="36" rx="4" fill="#34495E"/>
     <rect x="255" y="184" width="130" height="80" rx="6" fill="#EAECEE"/>
     <rect x="292" y="200" width="56" height="46" rx="4" fill="#D95F18"/>
     <g fill="#D5DBDB"><circle cx="248" cy="146" r="10"/><circle cx="320" cy="146" r="10"/><circle cx="392" cy="146" r="10"/><circle cx="248" cy="302" r="10"/><circle cx="320" cy="302" r="10"/><circle cx="392" cy="302" r="10"/></g>`
  );

  const RACKS = [
    { id: 'A', name: 'Rack A — Mechanical & Drive', zone: 'Bay 1 • Near CNC Line' },
    { id: 'B', name: 'Rack B — Pneumatics & Fluid', zone: 'Bay 2 • Press Shop' },
    { id: 'C', name: 'Rack C — Electrical & Switchgear', zone: 'Bay 3 • Panel Room' },
    { id: 'D', name: 'Rack D — Sensors & Seals', zone: 'Bay 4 • Automation Cell' }
  ];

  const SEED_LOCATIONS = [
    { code: 'BIN-A01-01', rack: 'A', shelf: '01', bin: '01', description: 'Deep-groove ball bearings (SKF)' },
    { code: 'BIN-A01-02', rack: 'A', shelf: '01', bin: '02', description: 'Industrial V-Belts B-series' },
    { code: 'BIN-A02-04', rack: 'A', shelf: '02', bin: '04', description: 'High-tensile DIN 912 fasteners' },
    { code: 'BIN-B01-02', rack: 'B', shelf: '01', bin: '02', description: '5/2-way pneumatic solenoid valves' },
    { code: 'BIN-B01-04', rack: 'B', shelf: '01', bin: '04', description: 'Brass push-in air fittings' },
    { code: 'BIN-C01-01', rack: 'C', shelf: '01', bin: '01', description: '3-Pole MCB circuit breakers' },
    { code: 'BIN-C01-03', rack: 'C', shelf: '01', bin: '03', description: '24VDC DIN-rail relay modules' },
    { code: 'BIN-C02-02', rack: 'C', shelf: '02', bin: '02', description: 'Power contactors (18A–32A)' },
    { code: 'BIN-D01-03', rack: 'D', shelf: '01', bin: '03', description: 'M12 inductive proximity sensors' },
    { code: 'BIN-D02-01', rack: 'D', shelf: '02', bin: '01', description: 'Hydraulic nitrile O-ring kits' }
  ];

  const SEED_PARTS = [
    {
      id: 'PT-1001',
      sku: 'SKF-6205-2RS',
      name: 'SKF 6205-2RS Deep Groove Ball Bearing',
      category: 'Mechanical',
      locationCode: 'BIN-A01-01',
      quantity: 28,
      minThreshold: 8,
      unit: 'pcs',
      unitPrice: 410,
      specs: '25×52×15 mm • Double rubber seal • High-speed steel',
      machineLine: 'CNC Turning Cell #1 & #3',
      photo: 'assets/bearing-6205.jpg',
      isRealPhoto: true,
      lastUpdated: '2026-08-20T09:15:00+05:30',
      updatedBy: 'Rajesh Sharma (Storekeeper)',
      discrepancyFlag: false,
      discrepancyNote: ''
    },
    {
      id: 'PT-1002',
      sku: 'SKF-6205-OPEN',
      name: 'Grease Shield Circlip Ring (25 mm Shaft)',
      category: 'Mechanical',
      locationCode: 'BIN-A01-01',
      quantity: 42,
      minThreshold: 12,
      unit: 'pcs',
      unitPrice: 18,
      specs: 'Internal DIN 471 retaining ring • Companion to 6205-2RS',
      machineLine: 'CNC Turning Cell #1 & #3',
      photo: 'assets/bearing-6205.jpg',
      isRealPhoto: true,
      lastUpdated: '2026-08-19T17:40:00+05:30',
      updatedBy: 'Rajesh Sharma (Storekeeper)',
      discrepancyFlag: false,
      discrepancyNote: ''
    },
    {
      id: 'PT-1003',
      sku: 'SMC-VT307-5G',
      name: '5/2-Way Pneumatic Solenoid Valve (1/4" 24VDC)',
      category: 'Pneumatics',
      locationCode: 'BIN-B01-02',
      quantity: 3,
      minThreshold: 5,
      unit: 'pcs',
      unitPrice: 1850,
      specs: '24VDC coil • G1/4" ports • 0.15–0.8 MPa operating pressure',
      machineLine: 'Hydraulic Press Line #2',
      photo: 'assets/solenoid-valve.jpg',
      isRealPhoto: true,
      lastUpdated: '2026-08-20T11:05:00+05:30',
      updatedBy: 'Rajesh Sharma (Storekeeper)',
      discrepancyFlag: true,
      discrepancyNote: 'Visual bin shows 1 valve; register says 3. Needs recount.'
    },
    {
      id: 'PT-1004',
      sku: 'FEN-VB-B54',
      name: 'Industrial Rubber V-Belt B-54',
      category: 'Mechanical',
      locationCode: 'BIN-A01-02',
      quantity: 9,
      minThreshold: 4,
      unit: 'pcs',
      unitPrice: 540,
      specs: 'Section B (17×11 mm) • 54" inside length • Anti-static',
      machineLine: 'Compressor House & Grinding Mill',
      photo: 'assets/vbelt-b54.jpg',
      isRealPhoto: true,
      lastUpdated: '2026-08-18T14:22:00+05:30',
      updatedBy: 'Anil Verma (Asst. Storekeeper)',
      discrepancyFlag: false,
      discrepancyNote: ''
    },
    {
      id: 'PT-1005',
      sku: 'OMR-E2E-M12N1',
      name: 'M12 Inductive Proximity Sensor (PNP NO)',
      category: 'Sensors',
      locationCode: 'BIN-D01-03',
      quantity: 14,
      minThreshold: 6,
      unit: 'pcs',
      unitPrice: 920,
      specs: '4 mm sensing range • 10–30VDC • IP67 stainless housing',
      machineLine: 'Auto-Assembly Conveyor #4',
      photo: 'assets/prox-sensor.jpg',
      isRealPhoto: true,
      lastUpdated: '2026-08-20T08:30:00+05:30',
      updatedBy: 'Rajesh Sharma (Storekeeper)',
      discrepancyFlag: false,
      discrepancyNote: ''
    },
    {
      id: 'PT-1006',
      sku: 'SCH-A9N-3P32',
      name: '3-Pole 32A DIN-Rail MCB Circuit Breaker',
      category: 'Electrical',
      locationCode: 'BIN-C01-01',
      quantity: 11,
      minThreshold: 4,
      unit: 'pcs',
      unitPrice: 780,
      specs: 'C-Curve • 10 kA breaking capacity • 415V AC',
      machineLine: 'Main LT Distribution Panel',
      photo: 'assets/mcb-breaker.jpg',
      isRealPhoto: true,
      lastUpdated: '2026-08-19T16:10:00+05:30',
      updatedBy: 'Suresh Nair (Electrical Lead)',
      discrepancyFlag: false,
      discrepancyNote: ''
    },
    {
      id: 'PT-1007',
      sku: 'NOR-OR-240',
      name: 'Nitrile O-Ring Hydraulic Seal Kit (240 pcs)',
      category: 'Seals',
      locationCode: 'BIN-D02-01',
      quantity: 2,
      minThreshold: 3,
      unit: 'kits',
      unitPrice: 1250,
      specs: 'NBR 70 Shore A • Ø12–Ø52 mm • Oil & coolant resistant',
      machineLine: 'Injection Molding Press #1–#3',
      photo: SVG_ORING,
      isRealPhoto: false,
      lastUpdated: '2026-08-17T12:00:00+05:30',
      updatedBy: 'Rajesh Sharma (Storekeeper)',
      discrepancyFlag: false,
      discrepancyNote: ''
    },
    {
      id: 'PT-1008',
      sku: 'DIN-912-M10X40',
      name: 'High-Tensile Hex Socket Cap Bolt M10×40',
      category: 'Fasteners',
      locationCode: 'BIN-A02-04',
      quantity: 160,
      minThreshold: 50,
      unit: 'pcs',
      unitPrice: 14,
      specs: 'Grade 12.9 • Black oxide finish • Pitch 1.5 mm',
      machineLine: 'General Jig & Fixture Maintenance',
      photo: SVG_BOLTS,
      isRealPhoto: false,
      lastUpdated: '2026-08-19T10:45:00+05:30',
      updatedBy: 'Anil Verma (Asst. Storekeeper)',
      discrepancyFlag: false,
      discrepancyNote: ''
    },
    {
      id: 'PT-1009',
      sku: 'OMR-MY2N-24DC',
      name: '24VDC 8-Pin Industrial Relay Module',
      category: 'Electrical',
      locationCode: 'BIN-C01-03',
      quantity: 0,
      minThreshold: 5,
      unit: 'pcs',
      unitPrice: 340,
      specs: 'DPDT 10A contacts • LED status • DIN rail base included',
      machineLine: 'PLC Control Cabinet #2',
      photo: SVG_RELAY,
      isRealPhoto: false,
      lastUpdated: '2026-08-20T07:55:00+05:30',
      updatedBy: 'Suresh Nair (Electrical Lead)',
      discrepancyFlag: false,
      discrepancyNote: ''
    },
    {
      id: 'PT-1010',
      sku: 'FES-PC8-02',
      name: 'Push-in Air Fitting PC8-02 (Brass)',
      category: 'Pneumatics',
      locationCode: 'BIN-B01-04',
      quantity: 22,
      minThreshold: 10,
      unit: 'pcs',
      unitPrice: 65,
      specs: '8 mm OD PU tube × 1/4" BSP male • Max 10 bar',
      machineLine: 'Pneumatic Clamp Stations',
      photo: SVG_FITTING,
      isRealPhoto: false,
      lastUpdated: '2026-08-16T15:30:00+05:30',
      updatedBy: 'Rajesh Sharma (Storekeeper)',
      discrepancyFlag: false,
      discrepancyNote: ''
    },
    {
      id: 'PT-1011',
      sku: 'SCH-LC1D18',
      name: '3-Pole Power Contactor LC1D18 (18A)',
      category: 'Electrical',
      locationCode: 'BIN-C02-02',
      quantity: 1,
      minThreshold: 3,
      unit: 'pcs',
      unitPrice: 1480,
      specs: 'AC-3 18A • 230VAC coil • 1NO+1NC auxiliary block',
      machineLine: 'Coolant Pump & Spindle Drive',
      photo: SVG_CONTACTOR,
      isRealPhoto: false,
      lastUpdated: '2026-08-19T18:05:00+05:30',
      updatedBy: 'Suresh Nair (Electrical Lead)',
      discrepancyFlag: false,
      discrepancyNote: ''
    }
  ];

  const SEED_LOGS = [
    {
      id: 'LOG-501',
      timestamp: '2026-08-20T13:42:10+05:30',
      action: 'FOUND',
      locationCode: 'BIN-A01-01',
      partSku: 'SKF-6205-2RS',
      partName: 'SKF 6205-2RS Deep Groove Ball Bearing',
      durationSec: 2.1,
      latencyMs: 14,
      note: 'Technician verified visually from CNC #1 call'
    },
    {
      id: 'LOG-502',
      timestamp: '2026-08-20T12:18:45+05:30',
      action: 'DISCREPANCY',
      locationCode: 'BIN-B01-02',
      partSku: 'SMC-VT307-5G',
      partName: '5/2-Way Pneumatic Solenoid Valve',
      durationSec: 3.4,
      latencyMs: 17,
      note: 'Flagged: only 1 physical unit found vs 3 in SQLite'
    },
    {
      id: 'LOG-503',
      timestamp: '2026-08-20T10:50:02+05:30',
      action: 'ISSUED',
      locationCode: 'BIN-D01-03',
      partSku: 'OMR-E2E-M12N1',
      partName: 'M12 Inductive Proximity Sensor',
      durationSec: 1.8,
      latencyMs: 12,
      note: 'Issued 1 pc for Conveyor #4 replacement'
    },
    {
      id: 'LOG-504',
      timestamp: '2026-08-20T09:12:33+05:30',
      action: 'FOUND',
      locationCode: 'BIN-C01-01',
      partSku: 'SCH-A9N-3P32',
      partName: '3-Pole 32A DIN-Rail MCB',
      durationSec: 2.6,
      latencyMs: 15,
      note: 'Confirmed availability before panel shutdown'
    }
  ];

  const PRD_DATA = {
    costDrivers: [
      { label: 'Lost Production', amount: 40000 },
      { label: 'Idle Worker Wages', amount: 20000 },
      { label: 'Delivery Penalties', amount: 150000 },
      { label: 'Defect Scrap', amount: 275000 },
      { label: 'Total Hidden Downtime Cost', amount: 7400000, isTotal: true }
    ],
    roadmap: [
      { year: '2026', title: 'Offline QR MVP', desc: 'Raspberry Pi + C++ server + SQLite WAL + real photo confirmation', active: true },
      { year: '2027', title: 'AR Guidance Layer', desc: 'Floating directional arrow guiding technician to exact shelf/box', active: false },
      { year: '2028', title: 'Digital Twin', desc: '3D exploded assemblies with machine fitment & wear history', active: false },
      { year: '2029', title: 'AI Predictive Reorder', desc: 'Scan-frequency & outage modeling for zero stockouts', active: false }
    ],
    initiatives: [
      { name: 'Make in India 2.0', note: 'Zero-Defect, Zero-Effect manufacturing' },
      { name: 'SAMARTH Udyog', note: 'MSME Industry 4.0 grant alignment' },
      { name: 'PLI (Auto)', note: 'Protects strict export delivery SLAs' },
      { name: 'Digital India', note: 'Offline-first grassroots digitization' }
    ]
  };

  global.AssetSeed = {
    RACKS,
    LOCATIONS: SEED_LOCATIONS,
    PARTS: SEED_PARTS,
    LOGS: SEED_LOGS,
    PRD: PRD_DATA
  };
})(window);
