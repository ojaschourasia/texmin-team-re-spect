/* Node unit tests for the pure-logic modules. Run:  node tests/test_logic.js */
'use strict';
const path = require('path');
const assert = require('assert');
const root = path.join(__dirname, '..', 'js');
['data', 'cave', 'router', 'telemetry', 'tracker', 'sim'].forEach((f) => require(path.join(root, f + '.js')));
const R = globalThis.Respect;
let pass = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('  ok  ', name); } catch (e) { console.error('  FAIL', name, '\n      ', e.message); process.exitCode = 1; } };

console.log('Cave generation');
R.MINES.forEach((m) => {
  [0, 1, 2].forEach((variant) => {
    t(m.id + ' v' + variant + ': builds, connected, has exits', () => {
      const c = R.Cave.buildCave(m, variant);
      assert(c.nodes.length > 10, 'too few nodes');
      const exits = c.nodes.filter((n) => n.exit);
      assert(exits.length === 3, 'expected 3 exits, got ' + exits.length);
      // connectivity from portal
      const seen = new Set(), q = [exits[0].id];
      while (q.length) { const u = q.pop(); if (seen.has(u)) continue; seen.add(u); c.adjMap.get(u).forEach((e) => q.push(R.Cave.otherEnd(e, u))); }
      assert.strictEqual(seen.size, c.nodes.length, 'graph not connected');
      assert(c.edges.every((e) => e.len > 0 && Number.isFinite(e.len)), 'bad edge length');
      assert(c.nodes.some((n) => n.type === 'refuge'), 'no refuge');
    });
  });
});

console.log('Routing');
const demo = R.Cave.buildCave(R.MINES.find((m) => m.id === 'kgf'), 0);
t('every node can reach an exit (no blocks)', () => {
  demo.nodes.forEach((n) => { const r = R.Router.planExits(demo, { node: n.id }, { mode: 'fast' }); assert(r.length > 0, n.id + ' stranded'); });
});
t('safest avoids hazard where an alternative exists / never worse exposure than fastest', () => {
  let better = 0, worse = 0;
  demo.nodes.forEach((n) => {
    const s = R.Router.planExits(demo, { node: n.id }, { mode: 'safe' })[0];
    const f = R.Router.planExits(demo, { node: n.id }, { mode: 'fast' })[0];
    if (s.exposure < f.exposure - 1e-6) better++;
    if (s.exposure > f.exposure + 1e-6) worse++;
  });
  assert.strictEqual(worse, 0, 'safe mode had more exposure than fast on ' + worse + ' nodes');
});
t('blocked tunnel is never used', () => {
  const c = R.Cave.buildCave(R.MINES.find((m) => m.id === 'hutti'), 0);
  const start = c.nodes.find((n) => n.name === 'L3-J5');
  const r0 = R.Router.planExits(c, { node: start.id }, { mode: 'fast' })[0];
  const e = r0.edges[0]; e.blocked = true;
  const r1 = R.Router.planExits(c, { node: start.id }, { mode: 'fast' });
  if (r1.length) assert(!r1[0].edges.includes(e), 'used blocked edge');
  e.blocked = false;
});
t('start mid-tunnel works and includes lead-in', () => {
  const c = R.Cave.buildCave(R.MINES.find((m) => m.id === 'zawar'), 0);
  const e = c.edges.find((x) => x.kind === 'drift');
  const r = R.Router.planExits(c, { edge: e.id, s: e.len / 2 }, { mode: 'safe' })[0];
  assert(r.lead && Math.abs(r.lead.len - e.len / 2) < 1e-6 || r.lead.len > 0);
  assert(r.steps.length >= 2 && r.steps[r.steps.length - 1].final);
});
t('turn-by-turn steps are well formed', () => {
  const r = R.Router.planExits(demo, { node: demo.nodes.find((n) => n.name === 'L5-J9').id }, { mode: 'safe' })[0];
  r.steps.forEach((s) => assert(typeof s.text === 'string' && s.text.length > 4 && !/undefined|NaN/.test(s.text), 'bad step: ' + s.text));
  const total = r.steps.filter((s) => !s.final).reduce((a, s) => a + s.dist, 0);
  assert(Math.abs(total - r.length) < 1, 'step distances ' + total + ' != route length ' + r.length);
});
t('all exits blocked -> falls back to refuge list', () => {
  const c = R.Cave.buildCave(R.MINES.find((m) => m.id === 'jharia'), 0);
  c.edges.forEach((e) => { if (e.kind === 'ramp' || e.kind === 'shaft') e.blocked = true; });
  const start = c.nodes.find((n) => n.type === 'junction');
  assert.strictEqual(R.Router.planExits(c, { node: start.id }, {}).length, 0);
  assert(R.Router.planRefuge(c, { node: start.id }, {}).length > 0);
});
t('alternate route differs from primary', () => {
  const start = { node: demo.nodes.find((n) => n.name === 'L4-J5').id };
  const all = R.Router.planExits(demo, start, { mode: 'safe' });
  const alt = R.Router.planAlternate(demo, start, all[0], { mode: 'safe' });
  if (alt) assert(alt.edges.map((e) => e.id).join() !== all[0].edges.map((e) => e.id).join());
});

console.log('Telemetry');
const { parseLine, Telemetry } = require(path.join(root, 'telemetry.js'));
t('parse JSON', () => { const s = parseLine('{"d":12.5,"h":90,"ch4":0.4,"bat":88}'); assert.deepStrictEqual(s, { d: 12.5, h: 90, ch4: 0.4, bat: 88 }); });
t('parse key=value', () => { const s = parseLine('d=3.2, h=180 ch4:0.9 temp=31.5 n=N12'); assert.strictEqual(s.d, 3.2); assert.strictEqual(s.tmp, 31.5); assert.strictEqual(s.n, 'N12'); });
t('reject junk', () => { assert.strictEqual(parseLine('hello world'), null); assert.strictEqual(parseLine('{bad json'), null); assert.strictEqual(parseLine(''), null); });
t('alarm levels', () => {
  const tel = new Telemetry();
  assert.strictEqual(tel.level('ch4', 0.2), 0); assert.strictEqual(tel.level('ch4', 1.0), 1); assert.strictEqual(tel.level('ch4', 2), 2);
  assert.strictEqual(tel.level('o2', 20.9), 0); assert.strictEqual(tel.level('o2', 19), 1); assert.strictEqual(tel.level('o2', 17), 2);
  tel.ingest({ ch4: 2 }); assert(tel.alarms.length === 1 && tel.alarms[0].level === 2);
});

console.log('Tracker + simulator pipeline');
t('simulated probe is tracked back onto the same tunnel position', () => {
  const c = R.Cave.buildCave(R.MINES.find((m) => m.id === 'khetri'), 0);
  const tel = new Telemetry(); const tr = new R.ProbeTracker(c);
  let maxErr = 0, trueSim;
  const sim = new R.Simulator(() => c, (s, via) => {
    tel.ingest(s, via); tr.update(s);
    const p = trueSim.pos(), q = tr.pos();
    maxErr = Math.max(maxErr, Math.hypot(p.x - q[0], p.y - q[1], p.z - q[2]));
  });
  trueSim = sim; sim.mult = 10; sim.reset();
  for (let i = 0; i < 4000; i++) sim.tick(0.25);
  assert(tr.odo > 1000, 'odometer ' + tr.odo);
  assert(maxErr < 25, 'tracking error too large: ' + maxErr.toFixed(1) + ' m');
  console.log('        distance travelled ' + Math.round(tr.odo) + ' m, max position error ' + maxErr.toFixed(1) + ' m');
});
t('tag snaps position', () => {
  const c = R.Cave.buildCave(R.MINES[0], 0); const tr = new R.ProbeTracker(c);
  const target = c.nodes.find((n) => n.name === 'L1-J4');
  assert(tr.update({ n: target.id }) === 'tag');
  const p = tr.pos(); assert(Math.hypot(p[0] - target.x, p[1] - target.y, p[2] - target.z) < 1e-6);
});
t('import/export round trip', () => {
  const c = R.Cave.buildCave(R.MINES[1], 0); const j = R.Cave.exportCave(c); const c2 = R.Cave.importCave(j);
  assert.strictEqual(c2.nodes.length, c.nodes.length); assert.strictEqual(c2.edges.length, c.edges.length);
  assert(R.Router.planExits(c2, { node: c2.nodes[10].id }, {}).length > 0);
  assert.throws(() => R.Cave.importCave('{"nodes":[],"edges":[]}'));
});

console.log('\n' + pass + ' checks passed' + (process.exitCode ? ' — WITH FAILURES' : ''));
