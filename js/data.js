/* TEXMIN · Team Re-spect — mine catalogue
 * Coordinates are approximate. Cave layouts are PROCEDURALLY GENERATED illustrations
 * typed by mine style (hard-rock drifts / coal room-and-pillar / narrow seam).
 * They are NOT official surveys: import a real mine plan as JSON for real use.
 */
(function (g) {
  'use strict';
  const R = (g.Respect = g.Respect || {});

  R.MINES = [
    {
      id: 'demo', name: 'IIIT Manipur Demo Cave (test rig)', short: 'Demo Cave',
      state: 'Manipur', mineral: 'Training', lat: 24.76, lon: 93.93,
      depth: 60, levels: 2, spacing: 30, style: 'drift',
      note: 'Small safe cave for probe trials, demos and teaching.'
    },
    {
      id: 'kgf', name: 'Kolar Gold Fields (Champion Reef)', short: 'Kolar Gold Fields',
      state: 'Karnataka', mineral: 'Gold', lat: 12.95, lon: 78.27,
      depth: 3000, levels: 5, spacing: 45, style: 'drift',
      note: 'Historic ultra-deep hard-rock gold field (closed 2001). Levels shown are compressed.'
    },
    {
      id: 'hutti', name: 'Hutti Gold Mine', short: 'Hutti Gold',
      state: 'Karnataka', mineral: 'Gold', lat: 16.2, lon: 76.65,
      depth: 700, levels: 4, spacing: 45, style: 'drift',
      note: 'Underground hard-rock gold workings with declines and shafts.'
    },
    {
      id: 'khetri', name: 'Khetri Copper Complex', short: 'Khetri Copper',
      state: 'Rajasthan', mineral: 'Copper', lat: 28.0, lon: 75.79,
      depth: 600, levels: 4, spacing: 42, style: 'drift',
      note: 'Hard-rock copper workings in the Aravalli belt.'
    },
    {
      id: 'zawar', name: 'Zawar Zinc Mines', short: 'Zawar Zinc',
      state: 'Rajasthan', mineral: 'Zinc', lat: 24.35, lon: 73.73,
      depth: 400, levels: 3, spacing: 45, style: 'drift',
      note: 'One of the oldest zinc mining regions in the world.'
    },
    {
      id: 'rampura', name: 'Rampura Agucha (zinc–lead)', short: 'Rampura Agucha',
      state: 'Rajasthan', mineral: 'Zinc-Lead', lat: 25.83, lon: 74.72,
      depth: 400, levels: 4, spacing: 48, style: 'drift',
      note: 'Underground zinc-lead operation with trackless declines.'
    },
    {
      id: 'agnigundala', name: 'Agnigundala (lead–zinc)', short: 'Agnigundala',
      state: 'Andhra Pradesh', mineral: 'Lead-Zinc', lat: 15.97, lon: 79.25,
      depth: 300, levels: 3, spacing: 40, style: 'drift',
      note: 'Lead-zinc workings in the Cuddapah basin.'
    },
    {
      id: 'mosabani', name: 'Mosabani Copper Mine', short: 'Mosabani',
      state: 'Jharkhand', mineral: 'Copper', lat: 22.55, lon: 86.47,
      depth: 500, levels: 3, spacing: 45, style: 'drift',
      note: 'Copper belt of Singhbhum.'
    },
    {
      id: 'jharia', name: 'Jharia Coalfield (underground)', short: 'Jharia Coal',
      state: 'Jharkhand', mineral: 'Coal', lat: 23.75, lon: 86.42,
      depth: 350, levels: 2, spacing: 55, style: 'grid',
      note: 'Room-and-pillar coal workings. Methane and fire-risk zones are typical hazards.'
    },
    {
      id: 'raniganj', name: 'Raniganj Coalfield (underground)', short: 'Raniganj Coal',
      state: 'West Bengal', mineral: 'Coal', lat: 23.62, lon: 87.13,
      depth: 300, levels: 2, spacing: 50, style: 'grid',
      note: 'India\'s oldest coalfield; room-and-pillar layouts.'
    },
    {
      id: 'singareni', name: 'Singareni — Kothagudem area', short: 'Singareni Coal',
      state: 'Telangana', mineral: 'Coal', lat: 17.55, lon: 80.62,
      depth: 400, levels: 2, spacing: 60, style: 'grid',
      note: 'Underground longwall / bord-and-pillar coal district.'
    },
    {
      id: 'chandrapur', name: 'Chandrapur coal belt (WCL)', short: 'Chandrapur Coal',
      state: 'Maharashtra', mineral: 'Coal', lat: 19.96, lon: 79.3,
      depth: 250, levels: 2, spacing: 50, style: 'grid',
      note: 'Underground coal panels in the Wardha valley.'
    },
    {
      id: 'jaintia', name: 'Jaintia Hills coal seams', short: 'Jaintia Hills Coal',
      state: 'Meghalaya', mineral: 'Coal', lat: 25.35, lon: 92.3,
      depth: 40, levels: 1, spacing: 18, style: 'seam',
      note: 'Low, narrow seam workings typical of the North-East. Tight spaces: probe-friendly.'
    }
  ];

  R.MINERAL_COLORS = {
    Training: '#27d3ee', Gold: '#ffc83d', Copper: '#ff7a3d', Zinc: '#9db4ff',
    'Zinc-Lead': '#b79bff', 'Lead-Zinc': '#b79bff', Coal: '#9aa7b5'
  };
})(globalThis);
