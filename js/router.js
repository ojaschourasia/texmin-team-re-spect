/* TEXMIN · Team Re-spect — safe-exit routing (hazard-aware Dijkstra) + turn-by-turn steps */
(function (g) {
  'use strict';
  const R = (g.Respect = g.Respect || {});
  const C = () => R.Cave;

  /* ---- tiny binary heap ---- */
  class Heap {
    constructor() { this.a = []; }
    get size() { return this.a.length; }
    push(k, v) {
      const a = this.a; a.push([k, v]); let i = a.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
    }
    pop() {
      const a = this.a, top = a[0], last = a.pop();
      if (a.length) {
        a[0] = last; let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1; let m = i;
          if (l < a.length && a[l][0] < a[m][0]) m = l;
          if (r < a.length && a[r][0] < a[m][0]) m = r;
          if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m;
        }
      }
      return top;
    }
  }

  const SPEED = { drift: 1.1, rampUp: 0.8, rampDown: 1.1, shaftUp: 0.25, shaftDown: 0.35 };
  const MODES = { safe: { k: 12, name: 'Safest' }, fast: { k: 2.5, name: 'Fastest' } };

  function edgeCost(e, mode, penalty) {
    if (e.blocked) return Infinity;
    let base = e.len;
    if (e.kind === 'ramp') base *= 1.15;
    else if (e.kind === 'shaft') base *= 4;
    const k = (MODES[mode] || MODES.safe).k;
    let c = base * (1 + k * (e.h || 0));
    if (penalty && penalty.has(e.id)) c *= penalty.get(e.id);
    return c;
  }

  function edgeTime(e, fromId, cave) {
    const A = cave.nodeMap.get(fromId), B = cave.nodeMap.get(C().otherEnd(e, fromId));
    const climbing = B.y > A.y + 0.01;
    let sp = SPEED.drift;
    if (e.kind === 'ramp') sp = climbing ? SPEED.rampUp : SPEED.rampDown;
    else if (e.kind === 'shaft') sp = climbing ? SPEED.shaftUp : SPEED.shaftDown;
    return (e.len / sp) * (1 + 0.6 * (e.h || 0));
  }

  /* multi-source Dijkstra. starts: [{id, cost0}] */
  function dijkstra(cave, starts, mode, penalty) {
    const dist = new Map(), prev = new Map(), done = new Set(), heap = new Heap();
    starts.forEach((s) => { dist.set(s.id, s.cost0 || 0); heap.push(s.cost0 || 0, s.id); });
    while (heap.size) {
      const [d, u] = heap.pop();
      if (done.has(u)) continue; done.add(u);
      for (const e of cave.adjMap.get(u)) {
        const c = edgeCost(e, mode, penalty);
        if (!isFinite(c)) continue;
        const v = C().otherEnd(e, u), nd = d + c;
        if (nd < (dist.has(v) ? dist.get(v) : Infinity)) { dist.set(v, nd); prev.set(v, { u, e }); heap.push(nd, v); }
      }
    }
    return { dist, prev };
  }

  function bearing(a, b) { return ((Math.atan2(b.x - a.x, b.z - a.z) * 180) / Math.PI + 360) % 360; }
  const CARD = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  const cardinal = (deg) => CARD[Math.round(deg / 45) % 8];
  function angDiff(a, b) { return ((b - a + 540) % 360) - 180; }

  function extractPath(cave, res, target) {
    const nodes = [target], edges = [];
    let cur = target;
    while (res.prev.has(cur)) { const { u, e } = res.prev.get(cur); nodes.push(u); edges.push(e); cur = u; }
    nodes.reverse(); edges.reverse();
    return { nodes, edges };
  }

  function summarize(cave, nodes, edges, lead) {
    let length = lead ? lead.len : 0, time = lead ? lead.len / SPEED.drift : 0, exposure = 0, maxH = lead ? (lead.h || 0) : 0, climb = 0, descend = 0;
    edges.forEach((e, i) => {
      length += e.len; time += edgeTime(e, nodes[i], cave); exposure += e.len * (e.h || 0); maxH = Math.max(maxH, e.h || 0);
      const dy = cave.nodeMap.get(nodes[i + 1]).y - cave.nodeMap.get(nodes[i]).y;
      if (dy > 0) climb += dy; else descend -= dy;
    });
    return { length, time, exposure, maxH, climb, descend };
  }

  /* start may be {node:id} or {edge:id, s:metres_from_edge.a}. Returns ranked exit routes. */
  function planExits(cave, start, opts) {
    opts = opts || {};
    const mode = opts.mode || 'safe';
    let starts = [], lead = null;
    if (start.node) starts = [{ id: start.node, cost0: 0 }];
    else if (start.edge) {
      const e = cave.edgeMap.get(start.edge);
      const pa = Math.max(0, Math.min(e.len, start.s));
      const k = (MODES[mode] || MODES.safe).k;
      const hc = 1 + k * (e.h || 0);
      starts = [{ id: e.a, cost0: pa * hc, back: pa }, { id: e.b, cost0: (e.len - pa) * hc, back: e.len - pa }];
      if (e.blocked) starts = []; // standing inside a blocked tunnel: no safe start
      lead = { edge: e, pa };
    }
    const res = dijkstra(cave, starts, mode, opts.penalty);
    const targetNodes = (opts.targets || cave.nodes.filter((n) => n.exit).map((n) => n.id));
    const out = [];
    targetNodes.forEach((t) => {
      if (!res.dist.has(t)) return;
      const { nodes, edges } = extractPath(cave, res, t);
      let L = null;
      if (lead) {
        const first = nodes[0], s0 = starts.find((s) => s.id === first);
        const A = cave.nodeMap.get(lead.edge.a), B = cave.nodeMap.get(lead.edge.b);
        const f = lead.pa / lead.edge.len;
        const pt = { x: A.x + (B.x - A.x) * f, y: A.y + (B.y - A.y) * f, z: A.z + (B.z - A.z) * f };
        L = { len: s0.back, point: pt, toNode: first, h: lead.edge.h || 0 };
      }
      const sum = summarize(cave, nodes, edges, L);
      out.push(Object.assign({ target: t, targetName: cave.nodeMap.get(t).name, nodes, edges, lead: L, cost: res.dist.get(t), mode }, sum));
    });
    out.sort((p, q) => p.cost - q.cost);
    out.forEach((r) => { r.steps = buildSteps(cave, r); r.risky = r.maxH >= 0.5; });
    return out;
  }

  /* second-best, deliberately different route to the same exit set */
  function planAlternate(cave, start, primary, opts) {
    const pen = new Map();
    primary.edges.forEach((e) => pen.set(e.id, 3));
    const all = planExits(cave, start, Object.assign({}, opts, { penalty: pen }));
    const key = (r) => r.edges.map((e) => e.id).join(',');
    return all.find((r) => key(r) !== key(primary)) || null;
  }

  /* nearest refuge chambers when no exit is reachable */
  function planRefuge(cave, start, opts) {
    const targets = cave.nodes.filter((n) => n.type === 'refuge').map((n) => n.id);
    return planExits(cave, start, Object.assign({}, opts, { targets }));
  }

  /* ---------- turn-by-turn ---------- */
  function turnWord(delta) {
    const a = Math.abs(delta), side = delta > 0 ? 'right' : 'left';
    if (a < 22) return { w: 'continue straight', icon: '⬆', straight: true };
    if (a < 60) return { w: 'bear ' + side, icon: side === 'right' ? '↗' : '↖' };
    if (a < 135) return { w: 'turn ' + side, icon: side === 'right' ? '➡' : '⬅' };
    if (a < 170) return { w: 'turn sharp ' + side, icon: side === 'right' ? '↘' : '↙' };
    return { w: 'make a U-turn', icon: '↩' };
  }

  function shaftText(st, endName) {
    return (st.up ? 'Climb the shaft ladderway up ' : 'Descend the shaft ladderway ') + Math.round(st.dist) + ' m to ' + endName +
      (st.passed.length ? ' (passing ' + st.passed.slice(0, 4).join(', ') + ')' : '');
  }

  function buildSteps(cave, route) {
    const steps = [], nodes = route.nodes, edges = route.edges;
    let acc = 0, prevBear = null;
    const nm = (id) => cave.nodeMap.get(id).name;
    const N = (id) => cave.nodeMap.get(id);

    if (route.lead && route.lead.len > 0.5) {
      const A = route.lead.point, B = N(route.lead.toNode);
      const br = bearing(A, B);
      steps.push({ icon: '⬆', text: 'Leave your position and head ' + cardinal(br) + ' for ' + Math.round(route.lead.len) + ' m to ' + nm(route.lead.toNode), dist: route.lead.len, startDist: 0, endNode: route.lead.toNode });
      acc = route.lead.len; prevBear = br;
    } else {
      steps.push({ icon: '●', text: 'Start at ' + nm(nodes[0]), dist: 0, startDist: 0, endNode: nodes[0] });
    }

    let cur = null;
    const flush = () => {
      if (!cur) return;
      const verb = cur.kind === 'ramp-up' ? 'follow the decline up' : cur.kind === 'ramp-down' ? 'follow the decline down' : 'follow the drift';
      const where = cardinal(cur.br) + ' for ' + Math.round(cur.dist) + ' m to ' + nm(cur.endNode);
      const core = cur.turn
        ? 'At ' + nm(cur.fromNode) + ' ' + cur.turn.w + ', then ' + verb + ' ' + where
        : verb.charAt(0).toUpperCase() + verb.slice(1) + ' ' + where;
      cur.text = core + (cur.hz >= 0.5 ? '  ⚠ hazard on this section' : '');
      steps.push(cur); cur = null;
    };
    edges.forEach((e, i) => {
      const A = N(nodes[i]), B = N(nodes[i + 1]);
      if (e.kind === 'shaft') {
        flush();
        const up = B.y > A.y, last = steps[steps.length - 1];
        if (last && last.shaft && last.up === up) { // merge consecutive shaft legs into one climb
          last.dist += e.len; last.endNode = B.id; last.passed.push(A.name); last.text = shaftText(last, nm(B.id));
        } else {
          const st = { icon: up ? '⇑' : '⇓', shaft: true, up, passed: [], dist: e.len, startDist: acc, endNode: B.id };
          st.text = shaftText(st, nm(B.id)); steps.push(st);
        }
        acc += e.len; prevBear = null; return;
      }
      const br = bearing(A, B);
      const turn = prevBear !== null ? turnWord(angDiff(prevBear, br)) : null;
      const kind = e.kind === 'ramp' ? (B.y - A.y > 0 ? 'ramp-up' : 'ramp-down') : 'drift';
      if (cur && cur.kind === kind && (!turn || turn.straight)) {
        cur.dist += e.len; cur.endNode = B.id; cur.hz = Math.max(cur.hz, e.h || 0);
      } else {
        flush();
        cur = { icon: kind === 'ramp-up' ? '▲' : kind === 'ramp-down' ? '▼' : (turn ? turn.icon : '⬆'), kind, turn: turn && !turn.straight ? turn : null,
          fromNode: A.id, br, text: '', dist: e.len, startDist: acc, endNode: B.id, hz: e.h || 0 };
        if (turn && turn.straight && kind === 'drift') cur.icon = '⬆';
      }
      acc += e.len; prevBear = br;
    });
    flush();
    const T = nodes[nodes.length - 1];
    steps.push({ icon: '✔', text: 'You are out — arrive at ' + nm(T), dist: 0, startDist: acc, endNode: T, final: true });
    return steps;
  }

  /* polyline of a route for rendering / fly-through, with cumulative distance */
  function polyline(cave, route) {
    const pts = [];
    if (route.lead) pts.push([route.lead.point.x, route.lead.point.y, route.lead.point.z]);
    route.nodes.forEach((id) => { const n = cave.nodeMap.get(id); pts.push([n.x, n.y, n.z]); });
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
    return { pts, cum, total: cum[cum.length - 1] };
  }

  function formatTime(sec) {
    sec = Math.max(0, Math.round(sec));
    const m = Math.floor(sec / 60), s = sec % 60;
    return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min ' + (s < 10 ? '0' : '') + s + ' s';
  }

  function routeToText(cave, route) {
    const lines = ['TEXMIN · Team Re-spect — Safe exit route', cave.name, 'Exit: ' + route.targetName,
      'Distance: ' + Math.round(route.length) + ' m   ETA: ' + formatTime(route.time) + '   Mode: ' + (MODES[route.mode] || MODES.safe).name, ''];
    route.steps.forEach((s, i) => lines.push((i + 1) + '. ' + s.text));
    lines.push('', 'Illustrative guidance generated from the loaded map; follow official mine emergency procedures.');
    return lines.join('\n');
  }

  R.Router = { planExits, planAlternate, planRefuge, polyline, buildSteps, formatTime, routeToText, bearing, cardinal, angDiff, MODES, edgeCost };
  if (typeof module !== 'undefined') module.exports = R.Router;
})(globalThis);
