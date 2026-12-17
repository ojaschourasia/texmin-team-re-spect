/* TEXMIN · Team Re-spect — procedural cave generator, hazard model, import/export
 * Coordinates: x = east (m), y = up (m, surface = 0, underground negative), z = north (m)
 */
(function (g) {
  'use strict';
  const R = (g.Respect = g.Respect || {});

  /* ---------- seeded random ---------- */
  function hashSeed(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const shuffle = (arr, r) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  /* ---------- geometry helpers ---------- */
  const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  function segPointDist(p, a, b) {
    const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
    const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
    const l2 = abx * abx + aby * aby + abz * abz;
    let t = l2 ? (apx * abx + apy * aby + apz * abz) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const cx = a.x + abx * t, cy = a.y + aby * t, cz = a.z + abz * t;
    return { d: Math.hypot(p.x - cx, p.y - cy, p.z - cz), t, x: cx, y: cy, z: cz };
  }

  /* ---------- base layouts (shared by every level so shafts line up) ---------- */
  function baseDrift(r) {
    const K = 7, step = 44 + r() * 10, sep = 70 + r() * 18;
    const pts = [], A = [], B = [];
    let z = 0;
    for (let k = 0; k <= K; k++) {
      z += (r() - 0.5) * 26; z = Math.max(-26, Math.min(26, z));
      A.push(pts.length); pts.push({ x: k * step + (r() - 0.5) * 6, z });
    }
    for (let k = 0; k <= K; k++) {
      B.push(pts.length);
      pts.push({ x: k * step + (r() - 0.5) * 6, z: pts[A[k]].z + sep + (r() - 0.5) * 14 });
    }
    const fixed = [], optional = [];
    for (let k = 0; k < K; k++) {
      fixed.push([A[k], A[k + 1], 'main']);
      fixed.push([B[k], B[k + 1], 'main']);
    }
    for (let k = 0; k <= K; k++) {
      (k === 1 || k === K - 1 ? fixed : optional).push([A[k], B[k], 'cross']);
    }
    return { style: 'drift', pts, fixed, optional, west: A[0], east: B[K], shaft: A[2], vent: B[K - 2], A, B, K };
  }

  function baseGrid(r) {
    const nx = 8, nz = 5, sp = 32 + r() * 6;
    const pts = [], id = (i, j) => j * nx + i;
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++)
        pts.push({ x: i * sp + (r() - 0.5) * 5, z: j * sp + (r() - 0.5) * 5 });
    const optional = [];
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        if (i < nx - 1) optional.push([id(i, j), id(i + 1, j), 'entry']);
        if (j < nz - 1) optional.push([id(i, j), id(i, j + 1), 'entry']);
      }
    return { style: 'grid', pts, fixed: [], optional, west: id(0, 0), east: id(nx - 1, nz - 1),
      shaft: id(2, 1), vent: id(nx - 3, nz - 2), grid: true };
  }

  function baseSeam(r) {
    const pts = [], fixed = [], optional = [], S = [], tips = {};
    let z = 0;
    for (let k = 0; k <= 5; k++) {
      z += (r() - 0.5) * 20;
      S.push(pts.length); pts.push({ x: k * 36, z });
    }
    for (let k = 0; k < 5; k++) fixed.push([S[k], S[k + 1], 'main']);
    [1, 3, 5].forEach((k) => {
      [-1, 1].forEach((sd) => {
        let prev = S[k], zz = pts[S[k]].z, xx = pts[S[k]].x;
        for (let m = 0; m < 3; m++) {
          zz += sd * (28 + r() * 10); xx += (r() - 0.5) * 18;
          const id = pts.length; pts.push({ x: xx, z: zz });
          fixed.push([prev, id, 'stope']); prev = id;
        }
        tips[k + ':' + sd] = prev;
      });
    });
    optional.push([tips['1:1'], tips['3:1'], 'cross'], [tips['3:-1'], tips['5:-1'], 'cross']);
    return { style: 'seam', pts, fixed, optional, west: S[0], east: S[5], shaft: tips['1:-1'], vent: tips['5:1'] };
  }

  function connectedAfterRemoval(n, links, skip) {
    const parent = Array.from({ length: n }, (_, i) => i);
    const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    links.forEach((l, i) => { if (i !== skip) parent[find(l[0])] = find(l[1]); });
    const root = find(0);
    for (let i = 1; i < n; i++) if (find(i) !== root) return false;
    return true;
  }

  function levelLinks(base, r) {
    const n = base.pts.length;
    if (base.grid) {
      const links = shuffle(base.optional.slice(), r);
      let toDrop = Math.floor(links.length * 0.2);
      for (let i = links.length - 1; i >= 0 && toDrop > 0; i--) {
        if (connectedAfterRemoval(n, links, i)) { links.splice(i, 1); toDrop--; }
      }
      return links;
    }
    const links = base.fixed.slice();
    base.optional.forEach((l) => { if (r() < 0.55) links.push(l); });
    return links;
  }

  /* ---------- cave object ---------- */
  function indexCave(cave) {
    cave.nodeMap = new Map(cave.nodes.map((n) => [n.id, n]));
    cave.edgeMap = new Map(cave.edges.map((e) => [e.id, e]));
    cave.adjMap = new Map(cave.nodes.map((n) => [n.id, []]));
    cave.edges.forEach((e) => {
      cave.adjMap.get(e.a).push(e);
      cave.adjMap.get(e.b).push(e);
    });
    return cave;
  }
  const otherEnd = (e, id) => (e.a === id ? e.b : e.a);

  function recomputeHazards(cave) {
    cave.edges.forEach((e) => {
      const A = cave.nodeMap.get(e.a), B = cave.nodeMap.get(e.b);
      let h = 0, kindOf = null;
      cave.zones.forEach((z) => {
        if (z.active === false) return;
        const d = segPointDist(z, A, B).d;
        if (d < z.r) {
          const v = z.sev * (1 - 0.5 * (d / z.r));
          if (v > h) { h = v; kindOf = z.type; }
        }
      });
      e.h = h; e.hType = kindOf;
    });
    return cave;
  }

  let zoneCounter = 0;
  function addZone(cave, z) {
    const zone = Object.assign({ id: 'Z' + (++zoneCounter) + '_' + Math.random().toString(36).slice(2, 6),
      type: 'gas', r: 26, sev: 0.8, source: 'user', active: true, name: '' }, z);
    if (!zone.name) zone.name = ({ gas: 'Gas pocket', water: 'Water ingress', collapse: 'Roof-fall zone', heat: 'Heat / fire zone' })[zone.type] || 'Hazard';
    cave.zones.push(zone);
    recomputeHazards(cave);
    return zone;
  }
  function removeZone(cave, id) {
    const i = cave.zones.findIndex((z) => z.id === id);
    if (i >= 0) cave.zones.splice(i, 1);
    recomputeHazards(cave);
  }

  function finalize(cave) {
    // bounds
    const b = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    cave.nodes.forEach((n) => {
      [n.x, n.y, n.z].forEach((v, i) => { b.min[i] = Math.min(b.min[i], v); b.max[i] = Math.max(b.max[i], v); });
    });
    b.center = b.min.map((v, i) => (v + b.max[i]) / 2);
    b.radius = Math.max(40, Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2);
    cave.bounds = b;
    cave.stats = {
      nodes: cave.nodes.length, edges: cave.edges.length,
      length: Math.round(cave.edges.reduce((s, e) => s + e.len, 0)),
      exits: cave.nodes.filter((n) => n.exit).length,
      depth: Math.round(-b.min[1])
    };
    return cave;
  }

  function buildCave(mine, variant) {
    variant = variant || 0;
    const r = mulberry32(hashSeed(mine.id + ':' + variant));
    const baseR = mulberry32(hashSeed(mine.id + ':base:' + variant));
    const base = (mine.style === 'grid' ? baseGrid : mine.style === 'seam' ? baseSeam : baseDrift)(baseR);
    const L = mine.levels, s = mine.spacing;
    const nodes = [], edges = [];
    const addNode = (o) => { o.id = 'N' + nodes.length; nodes.push(o); return o; };
    const byId = (id) => nodes[+id.slice(1)];
    const widths = { main: 4.4, cross: 4.0, stope: 3.4, entry: 5.0, ramp: 4.6, shaft: 3.0 };
    const seamScale = mine.style === 'seam' ? 0.42 : 1;
    const addEdge = (a, b, kind, sub) => {
      const A = byId(a), B = byId(b);
      const e = { id: 'E' + edges.length, a, b, kind, sub: sub || kind, len: dist3(A, B),
        width: (widths[sub] || widths[kind] || 4) * (kind === 'drift' ? seamScale : 1),
        h: 0, hType: null, blocked: false };
      edges.push(e); return e;
    };

    const levelMaps = [];
    const levels = [{ n: 0, y: 0, name: 'Surface' }];
    for (let lvl = 1; lvl <= L; lvl++) {
      const y = -s * lvl;
      levels.push({ n: lvl, y, name: 'Level ' + lvl + ' (' + y + ' m)' });
      const map = base.pts.map((p, i) => addNode({ x: p.x, y, z: p.z, level: lvl, type: 'junction', name: 'L' + lvl + '-J' + (i + 1) }).id);
      levelMaps.push(map);
      levelLinks(base, r).forEach(([i, j, sub]) => addEdge(map[i], map[j], 'drift', sub));

      if (base.style === 'drift') {
        const cand = [];
        for (let k = 1; k < base.K; k++) { cand.push([base.A[k], -1]); cand.push([base.B[k], 1]); }
        shuffle(cand, r);
        const anchors = new Set([base.west, base.east, base.shaft, base.vent]);
        let made = 0;
        for (const [bi, side] of cand) {
          if (made >= 4 || anchors.has(bi)) continue;
          made++;
          let prev = map[bi];
          const len = 1 + Math.floor(r() * 2);
          for (let m = 0; m < len; m++) {
            const P = byId(prev);
            const nn = addNode({ x: P.x + (r() - 0.5) * 14, y, z: P.z + side * (34 + r() * 14), level: lvl,
              type: m === len - 1 ? 'deadend' : 'junction', name: 'L' + lvl + '-S' + made + (len > 1 ? String.fromCharCode(97 + m) : '') });
            addEdge(prev, nn.id, 'drift', 'stope'); prev = nn.id;
          }
        }
      }

      // station roles
      const mark = (idx, type, name) => { const n = byId(map[idx]); n.type = type; n.name = name; return n; };
      mark(base.shaft, 'shaftStation', 'Shaft Stn L' + lvl);
      mark(base.vent, 'ventStation', 'Vent Stn L' + lvl);
      mark(lvl % 2 ? base.west : base.east, 'declineStation', 'Decline Stn L' + lvl);

      // refuge chambers
      const anchors = new Set([base.west, base.east, base.shaft, base.vent]);
      const eligible = nodes.filter((n) => n.level === lvl && n.type === 'junction' && !anchors.has(map.indexOf(n.id)) && (cavNeighbours(edges, n.id) >= 2));
      shuffle(eligible, r);
      const nRef = L === 1 || mine.style === 'seam' ? 2 : 1;
      eligible.slice(0, nRef).forEach((n, i) => { n.type = 'refuge'; n.name = 'Refuge RC-' + lvl + (nRef > 1 ? String.fromCharCode(65 + i) : ''); });
    }

    // ramp builder
    const ramp = (fromId, toId, label) => {
      const A = byId(fromId), B = byId(toId);
      const segs = 3; let prev = fromId;
      for (let k = 1; k <= segs; k++) {
        const t = k / segs; let id;
        if (k === segs) id = toId;
        else id = addNode({ x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t, z: A.z + (B.z - A.z) * t,
          level: A.level != null && B.level != null ? (t < 0.5 ? A.level : B.level) : (B.level), type: 'ramp', name: label + ' #' + k }).id;
        addEdge(prev, id, 'ramp', 'ramp'); prev = id;
      }
    };

    // portal + decline chain
    const west = byId(levelMaps[0][base.west]);
    const portal = addNode({ x: west.x - 6 * s, y: 0, z: west.z, level: 0, type: 'portal', exit: true, name: 'Main Portal (Adit)' });
    ramp(portal.id, levelMaps[0][base.west], 'Main decline');
    for (let lvl = 1; lvl < L; lvl++) {
      const from = lvl % 2 ? levelMaps[lvl - 1][base.west] : levelMaps[lvl - 1][base.east];
      const to = lvl % 2 ? levelMaps[lvl][base.east] : levelMaps[lvl][base.west];
      ramp(from, to, 'Decline L' + lvl + '→L' + (lvl + 1));
    }

    // shaft + vent raise (vertical, ladderway)
    const vertical = (idx, collarType, collarName) => {
      const P = base.pts[idx];
      const collar = addNode({ x: P.x, y: 0, z: P.z, level: 0, type: collarType, exit: true, name: collarName });
      let prev = collar.id;
      for (let lvl = 1; lvl <= L; lvl++) { addEdge(prev, levelMaps[lvl - 1][idx], 'shaft', 'shaft'); prev = levelMaps[lvl - 1][idx]; }
    };
    vertical(base.shaft, 'shaftCollar', 'Main Shaft Collar');
    vertical(base.vent, 'ventCollar', 'Vent Raise Collar');

    const cave = {
      id: mine.id, name: mine.name, mine, variant, style: mine.style, levels,
      nodes, edges, zones: [], source: 'generated'
    };
    indexCave(cave);

    // survey hazards
    const hz = ['gas', 'water', 'collapse', 'heat'];
    if (mine.style === 'grid') { hz[1] = 'gas'; hz[3] = 'collapse'; }
    const cands = nodes.filter((n) => n.type === 'junction' || n.type === 'deadend');
    shuffle(cands, r);
    const nz = L >= 3 ? 4 : 3;
    for (let i = 0; i < nz && i < cands.length; i++) {
      const type = hz[i % hz.length];
      cave.zones.push({ id: 'Z0' + i, type, x: cands[i].x, y: cands[i].y, z: cands[i].z,
        r: 22 + r() * 14, sev: 0.55 + r() * 0.4, source: 'survey', active: true,
        name: ({ gas: 'Gas pocket', water: 'Water ingress', collapse: 'Roof-fall zone', heat: 'Heat / fire zone' })[type] });
    }
    recomputeHazards(cave);
    return finalize(cave);
  }
  function cavNeighbours(edges, id) {
    let c = 0; for (const e of edges) if (e.a === id || e.b === id) c++; return c;
  }

  /* ---------- import / export ---------- */
  function exportCave(cave) {
    return JSON.stringify({
      format: 'texmin-respect-cave/1', id: cave.id, name: cave.name, mine: cave.mine && cave.mine.id,
      units: 'metres; x=east, y=up (surface 0), z=north',
      nodes: cave.nodes.map((n) => ({ id: n.id, name: n.name, type: n.type, x: +n.x.toFixed(2), y: +n.y.toFixed(2), z: +n.z.toFixed(2), exit: !!n.exit || undefined })),
      edges: cave.edges.map((e) => ({ id: e.id, a: e.a, b: e.b, kind: e.kind, width: e.width, blocked: e.blocked || undefined })),
      zones: cave.zones.map((z) => ({ type: z.type, name: z.name, x: z.x, y: z.y, z: z.z, r: z.r, sev: z.sev, source: z.source }))
    }, null, 2);
  }

  function importCave(json) {
    const d = typeof json === 'string' ? JSON.parse(json) : json;
    if (!d || !Array.isArray(d.nodes) || !Array.isArray(d.edges)) throw new Error('JSON needs "nodes" and "edges" arrays.');
    if (d.nodes.length < 2 || d.nodes.length > 5000) throw new Error('Node count must be between 2 and 5000.');
    const ids = new Set();
    const nodes = d.nodes.map((n, i) => {
      const id = String(n.id != null ? n.id : 'N' + i);
      if (ids.has(id)) throw new Error('Duplicate node id: ' + id);
      ids.add(id);
      const x = +n.x, y = +n.y, z = +n.z;
      if (![x, y, z].every(Number.isFinite)) throw new Error('Node ' + id + ' has non-numeric x/y/z.');
      const type = n.type || (n.exit ? 'portal' : 'junction');
      return { id, name: String(n.name || id), type, x, y, z, exit: !!n.exit || /portal|collar|exit/i.test(type), level: 0 };
    });
    const edges = [];
    d.edges.forEach((e, i) => {
      const a = String(e.a != null ? e.a : e.from), b = String(e.b != null ? e.b : e.to);
      if (!ids.has(a) || !ids.has(b)) throw new Error('Edge ' + i + ' references an unknown node.');
      if (a === b) return;
      edges.push({ id: String(e.id || 'E' + i), a, b, kind: e.kind || 'drift', sub: e.kind || 'drift',
        len: 0, width: +e.width > 0 ? +e.width : 4, h: 0, hType: null, blocked: !!e.blocked });
    });
    const map = new Map(nodes.map((n) => [n.id, n]));
    edges.forEach((e) => { e.len = dist3(map.get(e.a), map.get(e.b)); if (e.kind !== 'ramp' && e.kind !== 'shaft') e.kind = 'drift'; });
    // levels from distinct y values (5 m buckets)
    const ys = [...new Set(nodes.map((n) => Math.round(n.y / 5) * 5))].sort((p, q) => q - p);
    const levels = ys.map((y, i) => ({ n: i, y, name: y >= 0 ? 'Surface' : 'Level ' + i + ' (' + y + ' m)' }));
    nodes.forEach((n) => {
      let best = 0, bd = Infinity;
      levels.forEach((l, i) => { const dd = Math.abs(l.y - n.y); if (dd < bd) { bd = dd; best = i; } });
      n.level = best;
    });
    const cave = { id: 'import', name: d.name || 'Imported survey', mine: { id: 'import', name: d.name || 'Imported survey', levels: levels.length - 1, spacing: 0, style: 'import', state: '—', mineral: '—', note: 'Imported from JSON.' },
      variant: 0, style: 'import', levels, nodes, edges, zones: [], source: 'import' };
    indexCave(cave);
    (d.zones || []).forEach((z) => {
      if ([z.x, z.y, z.z, z.r].every((v) => Number.isFinite(+v))) addZone(cave, { type: z.type || 'gas', x: +z.x, y: +z.y, z: +z.z, r: +z.r, sev: Math.min(1, Math.max(0.1, +z.sev || 0.8)), source: 'survey', name: z.name || '' });
    });
    recomputeHazards(cave);
    return finalize(cave);
  }

  R.Cave = { buildCave, importCave, exportCave, indexCave, recomputeHazards, addZone, removeZone,
    otherEnd, dist3, segPointDist, hashSeed, mulberry32, finalize };
  if (typeof module !== 'undefined') module.exports = R.Cave;
})(globalThis);
