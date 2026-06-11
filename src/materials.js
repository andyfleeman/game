// Structural material definitions.
// Units: meters, tonnes, seconds → force unit is kN (tonne·m/s²).
// maxTension / maxCompression = axial force (kN) at which a member fails.
// ea = axial stiffness EA (kN): strain under force F is F/EA. Tuned so
// members visibly flex at ~3-4% strain near their breaking load.
// Only `road` is drivable; everything else is structure that vehicles pass
// between (members are rendered as paired side trusses in 3D).

export const MATERIALS = {
  road: {
    id: 'road',
    name: 'Road Deck',
    key: '1',
    costPerM: 140,
    density: 0.32,
    ea: 12000,
    maxLen: 8,
    maxTension: 195,
    maxCompression: 240,
    drivable: true,
    tensionOnly: false,
    color: 0x3d3d46,
    desc: 'Asphalt deck. The only surface vehicles drive on. Heavy.',
  },
  wood: {
    id: 'wood',
    name: 'Wood',
    key: '2',
    costPerM: 45,
    density: 0.11,
    ea: 4200,
    maxLen: 7,
    maxTension: 155,
    maxCompression: 135,
    drivable: false,
    tensionOnly: false,
    color: 0x8a5a2b,
    desc: 'Cheap and light. Fine for short trusses, flexes under load.',
  },
  steel: {
    id: 'steel',
    name: 'Steel',
    key: '3',
    costPerM: 190,
    density: 0.26,
    ea: 14000,
    maxLen: 11,
    maxTension: 480,
    maxCompression: 420,
    drivable: false,
    tensionOnly: false,
    color: 0xb6bcc6,
    desc: 'Strong in tension and compression. Expensive. Long spans.',
  },
  concrete: {
    id: 'concrete',
    name: 'Concrete',
    key: '4',
    costPerM: 95,
    density: 0.55,
    ea: 20000,
    maxLen: 6,
    maxTension: 70,
    maxCompression: 750,
    drivable: false,
    tensionOnly: false,
    color: 0xa8a49c,
    desc: 'Superb in compression, brittle in tension. Piers and towers.',
  },
  cable: {
    id: 'cable',
    name: 'Cable',
    key: '5',
    costPerM: 70,
    density: 0.045,
    ea: 11000,
    maxLen: 18,
    maxTension: 380,
    maxCompression: Infinity, // goes slack instead — never fails in compression
    drivable: false,
    tensionOnly: true,
    color: 0x46505e,
    desc: 'Steel cable. Only carries tension. Hang your deck from it.',
  },
};

export const MATERIAL_ORDER = ['road', 'wood', 'steel', 'concrete', 'cable'];
