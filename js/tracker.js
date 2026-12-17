/* TEXMIN · Team Re-spect — probe localisation (dead-reckoning snapped to the tunnel graph)
 * The probe reports distance travelled + compass heading; we advance along the tunnel graph and
 * pick the branch that best matches the heading at each junction. Beacon tags (n) or absolute
 * coordinates (x,y,z) re-anchor the position and cancel drift.
 */
(function (g) {
  'use strict';
  const R = (g.Respect = g.Respect || {});

  const bearing = (a, b) => ((Math.atan2(b.x - a.x, b.z - a.z) * 180) / Math.PI + 360) % 360;
  const angDiff = (a, b) => ((b - a + 540) % 360) - 180;
  const traversable = (e) => e.kind !== 'shaft' && !e.blocked;

  class ProbeTracker {
    constructor(cave) { this.setCave(cave); }

    setCave(cave) { this.cave = cave; this.reset(); }

    reset() {
      const c = this.cave;
      const start = c.nodes.find((n) => n.type === 'portal') || c.nodes.find((n) => n.exit) || c.nodes[0];
      this.lastD = 0; this.heading = null; this.pitch = null; this.odo = 0; this.trail = []; this.corrections = 0; this.lostAt = 0;
      this.state = null;
      this.placeAtNode(start.id, null);
      this.pushTrail(true);
    }

    placeAtNode(id, towards) {
      const c = this.cave;
      const edges = c.adjMap.get(id).filter(traversable);
      const pick = (towards && edges.find((e) => R.Cave.otherEnd(e, id) === towards)) || edges[0];
      if (!pick) { this.state = { edge: null, from: id, to: id, s: 0 }; return; }
      this.state = { edge: pick, from: id, to: R.Cave.otherEnd(pick, id), s: 0 };
    }

    pos() {
      const st = this.state, c = this.cave;
      const A = c.nodeMap.get(st.from), B = c.nodeMap.get(st.to);
      if (!st.edge || A === B) return [A.x, A.y, A.z];
      const t = st.s / st.edge.len;
      return [A.x + (B.x - A.x) * t, A.y + (B.y - A.y) * t, A.z + (B.z - A.z) * t];
    }
    edgeBearing() {
      const st = this.state, c = this.cave;
      if (!st.edge) return this.heading || 0;
      return bearing(c.nodeMap.get(st.from), c.nodeMap.get(st.to));
    }
    nearest() {
      const st = this.state, c = this.cave;
      if (!st.edge) return { node: c.nodeMap.get(st.from), d: 0 };
      return st.s <= st.edge.len / 2 ? { node: c.nodeMap.get(st.from), d: st.s } : { node: c.nodeMap.get(st.to), d: st.edge.len - st.s };
    }
    /* position as a routing start: {edge,s} measured from edge.a */
    routeStart() {
      const st = this.state;
      if (!st.edge) return { node: st.from };
      const s = st.from === st.edge.a ? st.s : st.edge.len - st.s;
      if (s < 0.5) return { node: st.edge.a };
      if (st.edge.len - s < 0.5) return { node: st.edge.b };
      return { edge: st.edge.id, s };
    }

    pushTrail(force) {
      const p = this.pos(), last = this.trail[this.trail.length - 1];
      if (force || !last || Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) >= 1.5) {
        this.trail.push(p); if (this.trail.length > 3000) this.trail.shift();
      }
    }

    advance(dd, heading) {
      const c = this.cave, st = this.state;
      if (!(dd > 0) || !st.edge) return;
      this.odo += dd;
      // reversed? flip direction on the current edge
      // (not when this very movement reaches the junction: that is a legitimate switchback, resolved there)
      if (heading != null && Math.abs(angDiff(this.edgeBearing(), heading)) > 120 && dd < st.edge.len - st.s) {
        st.s = st.edge.len - st.s; const t = st.from; st.from = st.to; st.to = t;
      }
      let guard = 0;
      while (dd > 0 && guard++ < 300) {
        const rem = st.edge.len - st.s;
        if (dd < rem) { st.s += dd; dd = 0; break; }
        dd -= rem;
        const node = c.nodeMap.get(st.to), came = st.from;
        const cands = c.adjMap.get(st.to).filter(traversable);
        if (!cands.length) { st.s = st.edge.len; dd = 0; break; }
        const hdg = heading != null ? heading : this.edgeBearing();
        let best = null, bs = Infinity;
        cands.forEach((e) => {
          const o = R.Cave.otherEnd(e, st.to), O = c.nodeMap.get(o);
          let score = Math.abs(angDiff(hdg, bearing(node, O)));
          if (o === came && cands.length > 1) score += 30; // discourage noisy reversals
          if (this.pitch != null) { // pitch tells a decline from a level drift that leaves the junction in the same direction
            const ep = (Math.atan2(O.y - node.y, Math.hypot(O.x - node.x, O.z - node.z)) * 180) / Math.PI;
            score += Math.abs(this.pitch - ep) * 3;
          }
          if (score < bs) { bs = score; best = { e, o }; }
        });
        st.from = st.to; st.to = best.o; st.edge = best.e; st.s = 0;
      }
      this.pushTrail();
    }

    snapNode(id) {
      const c = this.cave;
      if (!c.nodeMap.has(id)) return false;
      const before = this.pos();
      this.placeAtNode(id, this.state.to);
      const after = this.pos();
      this.corrections++;
      this.lastCorrection = Math.hypot(before[0] - after[0], before[1] - after[1], before[2] - after[2]);
      this.pushTrail(true);
      return true;
    }

    snapXYZ(x, y, z) {
      const c = this.cave; let best = null;
      c.edges.forEach((e) => {
        if (!traversable(e)) return;
        const r = R.Cave.segPointDist({ x, y, z }, c.nodeMap.get(e.a), c.nodeMap.get(e.b));
        if (!best || r.d < best.d) best = { e, t: r.t, d: r.d };
      });
      if (!best) return false;
      this.state = { edge: best.e, from: best.e.a, to: best.e.b, s: best.t * best.e.len };
      this.corrections++;
      this.pushTrail(true);
      return true;
    }

    /* feed one telemetry sample */
    update(sample) {
      if (sample.n && this.snapNode(sample.n)) { if (sample.d != null) this.lastD = sample.d; return 'tag'; }
      if (sample.x != null && sample.z != null) { this.snapXYZ(sample.x, sample.y != null ? sample.y : this.pos()[1], sample.z); if (sample.d != null) this.lastD = sample.d; return 'xyz'; }
      if (sample.h != null) this.heading = ((sample.h % 360) + 360) % 360;
      if (sample.p != null) this.pitch = sample.p;
      if (sample.d != null) {
        if (sample.d < this.lastD) { this.lastD = sample.d; return 'sync'; } // probe rebooted / odometer reset
        const dd = sample.d - this.lastD; this.lastD = sample.d;
        if (dd > 0 && dd < 200) { this.advance(dd, this.heading); return 'move'; }
      }
      return null;
    }
  }

  R.ProbeTracker = ProbeTracker;
  if (typeof module !== 'undefined') module.exports = ProbeTracker;
})(globalThis);
