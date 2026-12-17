/* TEXMIN · Team Re-spect — probe simulator (feeds the SAME telemetry pipeline as real hardware) */
(function (g) {
  'use strict';
  const R = (g.Respect = g.Respect || {});

  const bearing = (a, b) => ((Math.atan2(b.x - a.x, b.z - a.z) * 180) / Math.PI + 360) % 360;
  const ok = (e) => e.kind !== 'shaft' && !e.blocked;

  class Simulator {
    constructor(getCave, emit) {
      this.getCave = getCave; this.emit = emit;
      this.timer = null; this.mult = 5; this.speed = 0.6; // m/s at x1
      this.running = false;
    }

    reset() {
      const c = this.getCave();
      const start = c.nodes.find((n) => n.type === 'portal') || c.nodes[0];
      this.visits = new Map(); this.d = 0; this.bat = 100; this.rnd = Math.random;
      this.st = null; this.placeAt(start.id, null);
    }

    placeAt(id, avoid) {
      const c = this.getCave();
      const cands = c.adjMap.get(id).filter(ok);
      if (!cands.length) { this.st = { edge: null, from: id, to: id, s: 0 }; return; }
      let best = null, bv = Infinity;
      cands.forEach((e) => {
        const o = R.Cave.otherEnd(e, id);
        let v = (this.visits.get(e.id) || 0) + this.rnd() * 0.5;
        if (o === avoid && cands.length > 1) v += 5;
        if (v < bv) { bv = v; best = e; }
      });
      this.visits.set(best.id, (this.visits.get(best.id) || 0) + 1);
      this.st = { edge: best, from: id, to: R.Cave.otherEnd(best, id), s: 0 };
    }

    start(opts) {
      if (this.running) return;
      this.mult = (opts && opts.mult) || this.mult;
      this.reset(); this.running = true;
      this.timer = setInterval(() => this.tick(0.25), 250);
      this.tick(0.25);
    }
    stop() { this.running = false; clearInterval(this.timer); this.timer = null; }

    pos() {
      const c = this.getCave(), st = this.st;
      const A = c.nodeMap.get(st.from), B = c.nodeMap.get(st.to);
      if (!st.edge) return { x: A.x, y: A.y, z: A.z };
      const t = st.s / st.edge.len;
      return { x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t, z: A.z + (B.z - A.z) * t };
    }

    tick(dt) {
      const c = this.getCave();
      if (!this.st) this.reset();
      let move = this.speed * this.mult * dt, st = this.st, moved = 0, guard = 0;
      while (move > 0 && st.edge && guard++ < 50) {
        const rem = st.edge.len - st.s;
        if (move < rem) { st.s += move; moved += move; move = 0; break; }
        move -= rem; moved += rem;
        const arrive = st.to, came = st.from;
        this.placeAt(arrive, came); st = this.st;
      }
      this.d += moved;
      const p = this.pos();
      const A = c.nodeMap.get(st.from), B = c.nodeMap.get(st.to);
      const hdg = st.edge ? bearing(A, B) : 0;
      const pitch = st.edge ? (Math.atan2(B.y - A.y, Math.hypot(B.x - A.x, B.z - A.z)) * 180) / Math.PI : 0;

      // sensors
      const n = () => (this.rnd() - 0.5);
      let ch4 = Math.max(0, 0.04 + n() * 0.04), co = Math.max(0, 2 + n() * 2), h2s = Math.max(0, n() * 0.4);
      let tmp = 22 + (-p.y) / 38 + n() * 0.6, hum = 78 + n() * 4;
      c.zones.forEach((z) => {
        if (z.active === false) return;
        const d = Math.hypot(p.x - z.x, p.y - z.y, p.z - z.z), reach = z.r * 1.3;
        if (d > reach) return;
        const k = z.sev * (1 - d / reach);
        if (z.type === 'gas') { ch4 += k * 2.6; co += k * 70; h2s += k * 14; }
        else if (z.type === 'heat') { tmp += k * 16; co += k * 30; }
        else if (z.type === 'water') { hum = 100; }
        else if (z.type === 'collapse') { co += k * 8; }
      });
      const o2 = Math.max(14, 20.9 - ch4 * 0.45 - Math.abs(n()) * 0.2);
      this.bat = Math.max(0, this.bat - 0.004 * this.mult);
      const rssi = -42 - 0.03 * this.d - 0.05 * (-p.y) + n() * 4;

      this.emit({
        d: +this.d.toFixed(2), h: +(hdg + n() * 3).toFixed(1), p: +(pitch + n()).toFixed(1), ch4: +ch4.toFixed(2), co: +co.toFixed(1), o2: +o2.toFixed(1),
        h2s: +h2s.toFixed(1), tmp: +tmp.toFixed(1), hum: +Math.min(100, hum).toFixed(0), bat: +this.bat.toFixed(1), rssi: +rssi.toFixed(0)
      }, 'sim');
    }
  }

  R.Simulator = Simulator;
  if (typeof module !== 'undefined') module.exports = Simulator;
})(globalThis);
