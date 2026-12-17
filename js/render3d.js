/* TEXMIN · Team Re-spect — dependency-free 3D cave renderer (Canvas 2D, software projection)
 * Works fully offline: no WebGL, no CDN, no libraries.
 * Controls: drag = orbit · right-drag / two fingers / Shift+drag = pan · wheel / pinch = zoom
 */
(function (g) {
  'use strict';
  const R = (g.Respect = g.Respect || {});

  const LEVEL_COLORS = [[76, 201, 240], [123, 156, 255], [179, 136, 255], [255, 122, 198], [255, 179, 71], [126, 224, 161]];
  const SURFACE_COLOR = [94, 234, 212];
  const ZONE_COLORS = { gas: [255, 190, 40], water: [60, 150, 255], collapse: [255, 90, 70], heat: [255, 120, 30] };
  const ZONE_ICON = { gas: 'CH₄', water: '≈', collapse: '▲', heat: '♨' };
  const rgba = (c, a) => 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + Math.max(0, Math.min(1, a)).toFixed(3) + ')';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerpAngle = (a, b, t) => { let d = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI; return a + d * t; };

  class CaveView {
    constructor(canvas, opts) {
      this.canvas = canvas; this.ctx = canvas.getContext('2d');
      this.opts = Object.assign({ rings: true, labels: false, lowPower: false, autoRotate: false, follow: false, xray: true }, opts || {});
      this.cave = null; this.routes = []; this.activeRoute = 0; this.probe = null; this.walker = null;
      this.filterLevel = null; this.selected = null; this.hover = null; this.tool = 'select';
      this.cam = { yaw: -0.5, pitch: 0.62, dist: 600, tx: 0, ty: 0, tz: 0 };
      this.goal = null; this.fly = null; this.t = 0; this.last = 0; this.running = false; this.dirty = true;
      this.onPick = null; this.onHover = null; this.onFlyProgress = null; this.onFlyEnd = null;
      this.P = []; this.pointers = new Map(); this._idle = 0;
      this._bind();
      this._resize();
      if (typeof ResizeObserver !== 'undefined') { this.ro = new ResizeObserver(() => this._resize()); this.ro.observe(canvas.parentElement || canvas); }
    }

    /* ---------- public API ---------- */
    setCave(cave) {
      this.cave = cave; this.routes = []; this.selected = null; this.hover = null; this.filterLevel = null; this.fly = null; this.walker = null;
      this.P = cave.nodes.map(() => ({ x: 0, y: 0, s: 1, d: 1 }));
      this.fit(true); this.invalidate();
    }
    setRoutes(routes, active) { this.routes = routes || []; this.activeRoute = active || 0; this.invalidate(); }
    setProbe(p) { this.probe = p; this.invalidate(); }
    setFilterLevel(n) { this.filterLevel = n; this.invalidate(); }
    setOption(k, v) { this.opts[k] = v; this.invalidate(); }
    setSelected(sel) { this.selected = sel; this.invalidate(); }
    invalidate() { this.dirty = true; }
    setActive(on) {
      if (on && !this.running) { this.running = true; this.last = performance.now(); this._resize(); requestAnimationFrame((t) => this._loop(t)); }
      else if (!on) this.running = false;
    }

    fit(instant) {
      const b = this.cave.bounds, R0 = b.radius;
      this._goto({ yaw: -0.55, pitch: 0.62, dist: R0 * 2.15 * (this.w < this.h ? Math.min(1.6, 1 / Math.max(0.5, this.w / this.h) * 0.95) : 1), tx: b.center[0], ty: b.center[1], tz: b.center[2] }, instant);
    }
    preset(name) {
      const b = this.cave.bounds, R0 = b.radius, c = b.center;
      if (name === 'plan') this._goto({ yaw: 0, pitch: Math.PI / 2 - 0.001, dist: R0 * 2.5, tx: c[0], ty: c[1], tz: c[2] });
      else if (name === 'side') this._goto({ yaw: 0, pitch: 0.12, dist: R0 * 2.8, tx: c[0], ty: c[1], tz: c[2] });
      else this.fit();
    }
    focusNode(id, dist) {
      const n = this.cave.nodeMap.get(id); if (!n) return;
      this._goto({ yaw: this.cam.yaw, pitch: this.cam.pitch, dist: dist || Math.min(this.cam.dist, 260), tx: n.x, ty: n.y, tz: n.z });
    }
    _goto(c, instant) {
      if (instant) { Object.assign(this.cam, c); this.goal = null; } else this.goal = Object.assign({}, this.cam, c);
      this.invalidate();
    }

    startFly(poly, speed) {
      if (!poly || poly.pts.length < 2) return;
      this.fly = { poly, s: 0, speed: speed || 40, seg: 0 };
      this.goal = null; this.opts.follow = false;
      this.cam.pitch = 0.5; this.cam.dist = 95;
      this.invalidate();
    }
    stopFly(done) {
      if (!this.fly) return; this.fly = null; this.walker = null;
      if (this.onFlyEnd) this.onFlyEnd(!!done);
      this.invalidate();
    }
    setFlySpeed(v) { if (this.fly) this.fly.speed = v; }

    /* ---------- sizing / input ---------- */
    _resize() {
      const p = this.canvas.parentElement || this.canvas;
      const w = Math.max(200, p.clientWidth), h = Math.max(200, p.clientHeight);
      this.dpr = Math.min(g.devicePixelRatio || 1, this.opts.lowPower ? 1 : 2);
      this.canvas.width = Math.round(w * this.dpr); this.canvas.height = Math.round(h * this.dpr);
      this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
      this.w = w; this.h = h; this.invalidate();
    }

    _bind() {
      const c = this.canvas;
      c.style.touchAction = 'none';
      c.addEventListener('contextmenu', (e) => e.preventDefault());
      c.addEventListener('pointerdown', (e) => {
        c.setPointerCapture(e.pointerId);
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), button: e.button, shift: e.shiftKey });
        this._gesture = null; this.goal = null; this._idle = 0;
      });
      c.addEventListener('pointermove', (e) => {
        const p = this.pointers.get(e.pointerId);
        if (!p) { if (e.pointerType === 'mouse') this._hoverAt(e); return; }
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        p.x = e.clientX; p.y = e.clientY; this._idle = 0;
        if (this.pointers.size === 1) {
          if (p.button === 2 || p.shift || p.button === 1) this._pan(dx, dy); else if (!this.fly) this._orbit(dx, dy);
          else this._orbit(dx * 0.4, dy * 0.4);
        } else if (this.pointers.size === 2) {
          const [a, b] = [...this.pointers.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          if (this._gesture) {
            this.cam.dist = clamp(this.cam.dist * (this._gesture.d / Math.max(d, 1)), 25, this.cave.bounds.radius * 9);
            this._pan(mx - this._gesture.mx, my - this._gesture.my);
          }
          this._gesture = { d, mx, my };
        }
        this.invalidate();
      });
      const up = (e) => {
        const p = this.pointers.get(e.pointerId); if (!p) return;
        this.pointers.delete(e.pointerId); this._gesture = null;
        const moved = Math.hypot(e.clientX - p.sx, e.clientY - p.sy);
        if (e.type === 'pointerup' && moved < 6 && performance.now() - p.t < 500 && this.pointers.size === 0 && p.button !== 2) {
          const r = c.getBoundingClientRect();
          const hit = this.pick(e.clientX - r.left, e.clientY - r.top);
          if (this.onPick) this.onPick(hit, e.clientX - r.left, e.clientY - r.top);
        }
      };
      c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
      c.addEventListener('wheel', (e) => {
        e.preventDefault(); this.goal = null;
        this.cam.dist = clamp(this.cam.dist * Math.exp(e.deltaY * 0.0012), 25, this.cave.bounds.radius * 9); this.invalidate();
      }, { passive: false });
      c.addEventListener('dblclick', () => this.fit());
      c.addEventListener('keydown', (e) => {
        const k = e.key; this.goal = null;
        if (k === 'ArrowLeft') this.cam.yaw -= 0.1; else if (k === 'ArrowRight') this.cam.yaw += 0.1;
        else if (k === 'ArrowUp') this.cam.pitch = clamp(this.cam.pitch + 0.08, 0.08, Math.PI / 2 - 0.001);
        else if (k === 'ArrowDown') this.cam.pitch = clamp(this.cam.pitch - 0.08, 0.08, Math.PI / 2 - 0.001);
        else if (k === '+' || k === '=') this.cam.dist *= 0.88; else if (k === '-') this.cam.dist *= 1.14;
        else if (k === '0') this.fit(); else return;
        e.preventDefault(); this.invalidate();
      });
      c.tabIndex = 0;
    }

    _orbit(dx, dy) {
      this.cam.yaw += dx * 0.0075;
      this.cam.pitch = clamp(this.cam.pitch + dy * 0.0065, 0.08, Math.PI / 2 - 0.001);
    }
    _pan(dx, dy) {
      const k = this.cam.dist / this._focal(), cy = Math.cos(this.cam.yaw), sy = Math.sin(this.cam.yaw), cp = Math.cos(this.cam.pitch), sp = Math.sin(this.cam.pitch);
      this.opts.follow = false; this.fly = this.fly; // keep fly if running
      this.cam.tx += (-dx * cy + dy * -sy * sp) * k;
      this.cam.ty += (dy * cp) * k;
      this.cam.tz += (-dx * sy + dy * cy * sp) * k;
    }
    _focal() { return Math.min(this.w, this.h) * 1.25; }

    _hoverAt(e) {
      if (!this.cave) return;
      const r = this.canvas.getBoundingClientRect();
      const hit = this.pick(e.clientX - r.left, e.clientY - r.top);
      const key = hit ? hit.type + hit.id : '';
      if (key !== (this.hover ? this.hover.type + this.hover.id : '')) {
        this.hover = hit; this.canvas.style.cursor = hit ? 'pointer' : 'grab'; this.invalidate();
      }
      if (this.onHover) this.onHover(hit, e.clientX - r.left, e.clientY - r.top);
    }

    /* ---------- projection ---------- */
    _prep() {
      const c = this.cam;
      this.cY = Math.cos(c.yaw); this.sY = Math.sin(c.yaw); this.cP = Math.cos(c.pitch); this.sP = Math.sin(c.pitch);
      this.f = this._focal(); this.cx = this.w / 2; this.cyy = this.h / 2;
    }
    _p(x, y, z, o) {
      const c = this.cam, dx = x - c.tx, dy = y - c.ty, dz = z - c.tz;
      const x1 = dx * this.cY + dz * this.sY, z1 = -dx * this.sY + dz * this.cY;
      const y2 = dy * this.cP + z1 * this.sP, d = c.dist - dy * this.sP + z1 * this.cP;
      const s = this.f / Math.max(d, 1);
      o.x = this.cx + x1 * s; o.y = this.cyy - y2 * s; o.s = s; o.d = d; return o;
    }

    /* ---------- picking ---------- */
    pick(px, py) {
      if (!this.cave) return null;
      this._prep();
      const cave = this.cave, P = this.P;
      cave.nodes.forEach((n, i) => this._p(n.x, n.y, n.z, P[i]));
      let best = null, bd = Infinity;
      cave.nodes.forEach((n, i) => {
        if (!this._levelVisible(n.level)) return;
        const d = Math.hypot(P[i].x - px, P[i].y - py), tol = Math.max(15, 3.5 * P[i].s + 6);
        const dd = d - (n.exit || n.type === 'refuge' ? 4 : 0);
        if (d < tol && dd < bd) { bd = dd; best = { type: 'node', id: n.id }; }
      });
      if (best) return best;
      cave.zones.forEach((z) => {
        const q = this._p(z.x, z.y, z.z, {}); const d = Math.hypot(q.x - px, q.y - py);
        if (d < Math.max(12, z.r * q.s * 0.5) && d < bd) { bd = d; best = { type: 'zone', id: z.id }; }
      });
      if (best) return best;
      bd = Infinity;
      cave.edges.forEach((e) => {
        const A = cave.nodeMap.get(e.a), B = cave.nodeMap.get(e.b);
        if (!this._levelVisible(A.level) && !this._levelVisible(B.level)) return;
        const pa = P[+e.a.slice(1)], pb = P[+e.b.slice(1)];
        if (!pa || !pb) return;
        const d = segDist2(px, py, pa.x, pa.y, pb.x, pb.y);
        const tol = Math.max(10, e.width * (pa.s + pb.s) * 0.3);
        if (d < tol && d < bd) { bd = d; best = { type: 'edge', id: e.id }; }
      });
      return best;
    }
    _levelVisible(l) { return this.filterLevel == null || l === this.filterLevel || l === 0; }

    /* ---------- loop ---------- */
    _loop(now) {
      if (!this.running) return;
      const dt = Math.min(0.1, (now - this.last) / 1000);
      const minDt = this.opts.lowPower ? 1 / 20 : 0;
      if (dt >= minDt) { this.last = now; this._step(dt); this.t += dt; this._draw(); }
      requestAnimationFrame((t) => this._loop(t));
    }

    _step(dt) {
      const c = this.cam;
      if (this.goal) {
        const k = 1 - Math.pow(0.0008, dt);
        ['dist', 'pitch', 'tx', 'ty', 'tz'].forEach((p) => (c[p] += (this.goal[p] - c[p]) * k));
        c.yaw = lerpAngle(c.yaw, this.goal.yaw, k);
        if (Math.abs(c.dist - this.goal.dist) < 0.5 && Math.abs(c.tx - this.goal.tx) < 0.3 && Math.abs(c.tz - this.goal.tz) < 0.3) this.goal = null;
      }
      if (this.fly) {
        const f = this.fly, poly = f.poly;
        f.s = Math.min(poly.total, f.s + f.speed * dt);
        while (f.seg < poly.pts.length - 2 && poly.cum[f.seg + 1] < f.s) f.seg++;
        const a = poly.pts[f.seg], b = poly.pts[f.seg + 1], segLen = poly.cum[f.seg + 1] - poly.cum[f.seg] || 1;
        const t = clamp((f.s - poly.cum[f.seg]) / segLen, 0, 1);
        const wx = a[0] + (b[0] - a[0]) * t, wy = a[1] + (b[1] - a[1]) * t, wz = a[2] + (b[2] - a[2]) * t;
        this.walker = [wx, wy, wz];
        const hx = b[0] - a[0], hz = b[2] - a[2];
        const k = 1 - Math.pow(0.02, dt);
        c.tx += (wx - c.tx) * k; c.ty += (wy - c.ty) * k; c.tz += (wz - c.tz) * k;
        if (Math.hypot(hx, hz) > 1) c.yaw = lerpAngle(c.yaw, -Math.atan2(hx, hz), 1 - Math.pow(0.15, dt));
        if (this.onFlyProgress) this.onFlyProgress(f.s, f.poly.total);
        if (f.s >= poly.total) this.stopFly(true);
      } else if (this.opts.follow && this.probe && this.probe.pos) {
        const k = 1 - Math.pow(0.05, dt), p = this.probe.pos;
        c.tx += (p[0] - c.tx) * k; c.ty += (p[1] - c.ty) * k; c.tz += (p[2] - c.tz) * k;
      } else if (this.opts.autoRotate && this.pointers.size === 0 && !this.goal) c.yaw += dt * 0.14;
    }

    /* ---------- drawing ---------- */
    _draw() {
      const ctx = this.ctx, cave = this.cave;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, this.w, this.h);
      if (!cave) return;
      this._prep();
      const P = this.P;
      cave.nodes.forEach((n, i) => this._p(n.x, n.y, n.z, P[i]));

      this._plates(ctx);

      const items = [];
      cave.edges.forEach((e) => {
        const pa = P[+e.a.slice(1)], pb = P[+e.b.slice(1)];
        if (pa.d < 4 && pb.d < 4) return;
        items.push({ d: (pa.d + pb.d) / 2, k: 0, e, pa, pb });
      });
      cave.nodes.forEach((n, i) => { if (P[i].d >= 4) items.push({ d: P[i].d - 3, k: 1, n, p: P[i] }); });
      cave.zones.forEach((z) => { if (z.active === false) return; const q = this._p(z.x, z.y, z.z, {}); if (q.d >= 4) items.push({ d: q.d + 2, k: 2, z, q }); });
      items.sort((a, b) => b.d - a.d);

      const dn = this.cam.dist, rr = cave.bounds.radius;
      items.forEach((it) => {
        const fog = clamp(1.15 - ((it.d - (dn - rr)) / (2.4 * rr)) * 0.75, 0.3, 1);
        if (it.k === 0) this._edge(ctx, it, fog);
        else if (it.k === 1) this._node(ctx, it, fog);
        else this._zone(ctx, it);
      });

      this._routes(ctx);
      this._trailAndProbe(ctx);
      this._selection(ctx);
      this._compass(ctx);
      this.dirty = false;
    }

    _plates(ctx) {
      if (this.fly) return; // inside the cave the level planes would just fill the screen
      const b = this.cave.bounds, m = 40, q = {};
      const x0 = b.min[0] - m, x1 = b.max[0] + m, z0 = b.min[2] - m, z1 = b.max[2] + m;
      const draw = (y, col, label, grid, strong) => {
        const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => { const o = {}; this._p(x, y, z, o); return o; });
        if (pts.some((p) => p.d < 5)) return;
        ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath();
        ctx.fillStyle = rgba(col, strong ? 0.07 : 0.03); ctx.fill();
        ctx.strokeStyle = rgba(col, strong ? 0.45 : 0.16); ctx.lineWidth = 1; ctx.stroke();
        if (grid && !this.opts.lowPower) {
          const step = 50; ctx.strokeStyle = rgba(col, 0.07); ctx.beginPath();
          for (let x = Math.ceil(x0 / step) * step; x < x1; x += step) { const a = this._p(x, y, z0, {}), c2 = this._p(x, y, z1, {}); ctx.moveTo(a.x, a.y); ctx.lineTo(c2.x, c2.y); }
          for (let z = Math.ceil(z0 / step) * step; z < z1; z += step) { const a = this._p(x0, y, z, {}), c2 = this._p(x1, y, z, {}); ctx.moveTo(a.x, a.y); ctx.lineTo(c2.x, c2.y); }
          ctx.stroke();
        }
        ctx.font = '600 11px system-ui, sans-serif'; ctx.fillStyle = rgba(col, strong ? 0.95 : 0.55);
        ctx.textAlign = 'left'; ctx.fillText(label, pts[3].x + 6, pts[3].y - 6);
      };
      draw(0, SURFACE_COLOR, 'SURFACE  0 m', true, this.filterLevel === 0);
      this.cave.levels.forEach((l) => {
        if (l.n === 0) return;
        const col = LEVEL_COLORS[(l.n - 1) % LEVEL_COLORS.length];
        if (this.filterLevel != null && this.filterLevel !== l.n) { if (!this.opts.xray) return; }
        draw(l.y, col, l.name.toUpperCase(), false, this.filterLevel === l.n);
      });
    }

    _levelColor(n) { return n <= 0 ? SURFACE_COLOR : LEVEL_COLORS[(n - 1) % LEVEL_COLORS.length]; }

    _edge(ctx, it, fog) {
      const { e, pa, pb } = it, cave = this.cave;
      const A = cave.nodeMap.get(e.a), B = cave.nodeMap.get(e.b);
      const lv = Math.max(A.level, B.level);
      let a = fog;
      if (this.filterLevel != null && !(A.level === this.filterLevel || B.level === this.filterLevel)) a *= this.opts.xray ? 0.13 : 0;
      if (a <= 0.01) return;
      const col = e.kind === 'ramp' ? [255, 176, 32] : e.kind === 'shaft' ? [167, 139, 250] : this._levelColor(lv);
      const s = (pa.s + pb.s) / 2, w = Math.max(1.6, e.width * s);
      ctx.lineCap = 'round';
      if (e.kind === 'shaft') {
        ctx.strokeStyle = 'rgba(0,0,0,' + (0.6 * a).toFixed(2) + ')'; ctx.lineWidth = Math.max(5, w * 1.6);
        line(ctx, pa, pb);
        ctx.strokeStyle = rgba(col, 0.95 * a); ctx.lineWidth = Math.max(2.5, w * 0.7); ctx.setLineDash([2, 4]);
        line(ctx, pa, pb); ctx.setLineDash([]);
      } else {
        ctx.strokeStyle = 'rgba(2,5,9,' + (0.55 * a).toFixed(2) + ')'; ctx.lineWidth = w * 1.55 + 2;
        line(ctx, pa, pb);
        ctx.strokeStyle = rgba(col, 0.2 * a); ctx.lineWidth = w;
        line(ctx, pa, pb);
        if (e.h > 0) { ctx.strokeStyle = 'rgba(255,70,60,' + (Math.min(0.75, e.h * 0.8) * a).toFixed(2) + ')'; ctx.lineWidth = w * 1.05; line(ctx, pa, pb); }
        if (this.opts.rings && !this.opts.lowPower && w > 6.5) this._rings(ctx, e, A, B, col, a, s);
        ctx.strokeStyle = rgba(col, 0.85 * a); ctx.lineWidth = Math.max(1, Math.min(2.2, w * 0.14)); line(ctx, pa, pb);
      }
      if (e.blocked) {
        ctx.strokeStyle = 'rgba(255,77,94,' + (0.95 * a).toFixed(2) + ')'; ctx.lineWidth = Math.max(2.5, w * 0.45); ctx.setLineDash([6, 5]);
        line(ctx, pa, pb); ctx.setLineDash([]);
        const mx = (pa.x + pb.x) / 2, my = (pa.y + pb.y) / 2, r = Math.max(6, w * 0.7);
        ctx.fillStyle = '#ff4d5e'; ctx.beginPath(); ctx.arc(mx, my, r, 0, 6.2832); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(mx - r * 0.45, my - r * 0.45); ctx.lineTo(mx + r * 0.45, my + r * 0.45); ctx.moveTo(mx + r * 0.45, my - r * 0.45); ctx.lineTo(mx - r * 0.45, my + r * 0.45); ctx.stroke();
      }
    }

    _rings(ctx, e, A, B, col, a, s) {
      const n = Math.max(1, Math.round(e.len / 13));
      const dx = (B.x - A.x) / e.len, dy = (B.y - A.y) / e.len, dz = (B.z - A.z) / e.len;
      let ux, uy, uz;
      const hz = Math.hypot(dx, dz);
      if (hz < 0.2) { ux = 1; uy = 0; uz = 0; } else { ux = dz / hz; uy = 0; uz = -dx / hz; }
      // v = d x u
      const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
      const hw = e.width / 2, hh = e.width * 0.42;
      ctx.strokeStyle = rgba(col, 0.26 * a); ctx.lineWidth = 1;
      const o = {};
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, cx = A.x + (B.x - A.x) * t, cy = A.y + (B.y - A.y) * t, cz = A.z + (B.z - A.z) * t;
        ctx.beginPath();
        for (let j = 0; j <= 12; j++) {
          const th = (j / 12) * 6.2832, cs = Math.cos(th) * hw, sn = Math.sin(th) * hh;
          this._p(cx + ux * cs + vx * sn, cy + uy * cs + vy * sn, cz + uz * cs + vz * sn, o);
          if (j) ctx.lineTo(o.x, o.y); else ctx.moveTo(o.x, o.y);
        }
        ctx.stroke();
      }
    }

    _node(ctx, it, fog) {
      const { n, p } = it;
      let a = fog;
      if (this.filterLevel != null && !this._levelVisible(n.level)) a *= this.opts.xray ? 0.15 : 0;
      if (a <= 0.02) return;
      const base = Math.max(2.2, Math.min(14, 3.2 * p.s));
      const sel = this.selected && this.selected.type === 'node' && this.selected.id === n.id;
      const hov = this.hover && this.hover.type === 'node' && this.hover.id === n.id;
      let label = null;
      ctx.globalAlpha = a;
      if (n.exit) {
        const r = Math.max(5, base * 1.7), pulse = 0.5 + 0.5 * Math.sin(this.t * 3 + p.x);
        const gr = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.2);
        gr.addColorStop(0, 'rgba(52,224,161,' + (0.5 + 0.2 * pulse).toFixed(2) + ')'); gr.addColorStop(1, 'rgba(52,224,161,0)');
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(p.x, p.y, r * 3.2, 0, 6.2832); ctx.fill();
        ctx.fillStyle = '#34e0a1'; ctx.strokeStyle = '#04150d'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.2832); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#04150d'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(p.x - r * 0.45, p.y); ctx.lineTo(p.x - r * 0.05, p.y + r * 0.4); ctx.lineTo(p.x + r * 0.5, p.y - r * 0.35); ctx.stroke();
        label = { t: 'EXIT · ' + n.name, c: '#34e0a1' };
      } else if (n.type === 'refuge') {
        const r = Math.max(4, base * 1.3);
        ctx.fillStyle = '#27d3ee'; ctx.strokeStyle = '#03181c'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.2832); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#03181c'; ctx.fillRect(p.x - r * 0.55, p.y - 1, r * 1.1, 2); ctx.fillRect(p.x - 1, p.y - r * 0.55, 2, r * 1.1);
        if (p.s > 0.9 || this.opts.labels) label = { t: n.name, c: '#27d3ee' };
      } else if (n.type === 'shaftStation' || n.type === 'ventStation' || n.type === 'declineStation') {
        const r = Math.max(3.4, base * 1.15), col = n.type === 'shaftStation' ? '#a78bfa' : n.type === 'ventStation' ? '#5eead4' : '#ffb020';
        ctx.fillStyle = col; ctx.strokeStyle = '#05070b'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(p.x, p.y - r); ctx.lineTo(p.x + r, p.y); ctx.lineTo(p.x, p.y + r); ctx.lineTo(p.x - r, p.y); ctx.closePath(); ctx.fill(); ctx.stroke();
        if (this.opts.labels && p.s > 0.7) label = { t: n.name, c: col };
      } else if (n.type === 'ramp') {
        ctx.fillStyle = 'rgba(255,176,32,.8)'; ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.6, base * 0.5), 0, 6.2832); ctx.fill();
      } else {
        ctx.fillStyle = n.type === 'deadend' ? '#7d8da0' : '#d9e8f5'; ctx.strokeStyle = '#05070b'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(2, base * 0.8), 0, 6.2832); ctx.fill(); ctx.stroke();
        if (this.opts.labels && p.s > 1.1) label = { t: n.name, c: '#a9b8c8' };
      }
      if (sel || hov) label = { t: n.name + (n.exit ? '' : '  ·  ' + (n.level > 0 ? 'L' + n.level : 'Surface')), c: sel ? '#ffb020' : '#e8eef5', big: true };
      ctx.globalAlpha = 1;
      if (label) pill(ctx, label.t, p.x, p.y - base - 9, label.c, a, label.big);
    }

    _zone(ctx, it) {
      const { z, q } = it, col = ZONE_COLORS[z.type] || ZONE_COLORS.gas;
      const r = Math.max(8, z.r * q.s), pulse = 0.5 + 0.5 * Math.sin(this.t * 2.4 + z.x);
      const gr = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, r);
      gr.addColorStop(0, rgba(col, 0.22 + 0.1 * pulse)); gr.addColorStop(0.7, rgba(col, 0.08)); gr.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, 6.2832); ctx.fill();
      ctx.strokeStyle = rgba(col, 0.5); ctx.lineWidth = 1; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.arc(q.x, q.y, r * 0.82, 0, 6.2832); ctx.stroke(); ctx.setLineDash([]);
      ctx.font = '700 ' + Math.max(10, Math.min(15, r * 0.34)) + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = rgba(col, 0.95); ctx.fillText(ZONE_ICON[z.type] || '!', q.x, q.y); ctx.textBaseline = 'alphabetic';
      if (z.source === 'probe') pill(ctx, 'PROBE-SENSED', q.x, q.y - r * 0.82 - 4, '#ff7a1a', 1, false);
    }

    _routes(ctx) {
      if (!this.routes.length) return;
      const cave = this.cave;
      this.routes.forEach((rt, idx) => {
        if (!rt) return;
        const active = idx === this.activeRoute;
        const pts = polyPts(rt, cave);
        const proj = pts.map((p) => this._p(p[0], p[1], p[2], {}));
        if (proj.some((p) => p.d < 4)) return;
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); proj.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        const col = active ? [52, 224, 161] : [255, 176, 32];
        ctx.strokeStyle = rgba(col, active ? 0.22 : 0.12); ctx.lineWidth = active ? 14 : 8; ctx.stroke();
        ctx.strokeStyle = rgba(col, active ? 1 : 0.8); ctx.lineWidth = active ? 4 : 2.6;
        ctx.setLineDash(active ? [12, 8] : [4, 9]); ctx.lineDashOffset = -this.t * (active ? 42 : 20); ctx.stroke(); ctx.setLineDash([]);
        if (active) {
          const s = proj[0]; ctx.fillStyle = '#ffb020'; ctx.strokeStyle = '#1a1100'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(s.x, s.y, 7, 0, 6.2832); ctx.fill(); ctx.stroke();
          pill(ctx, 'START', s.x, s.y - 14, '#ffb020', 1, true);
        }
      });
    }

    _trailAndProbe(ctx) {
      const pr = this.probe;
      if (pr && pr.trail && pr.trail.length > 1) {
        const tr = pr.trail, from = Math.max(0, tr.length - 700);
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.beginPath(); let started = false;
        for (let i = from; i < tr.length; i++) { const q = this._p(tr[i][0], tr[i][1], tr[i][2], {}); if (q.d < 4) continue; if (!started) { ctx.moveTo(q.x, q.y); started = true; } else ctx.lineTo(q.x, q.y); }
        ctx.strokeStyle = 'rgba(39,211,238,.9)'; ctx.lineWidth = 2.4; ctx.shadowColor = 'rgba(39,211,238,.8)'; ctx.shadowBlur = this.opts.lowPower ? 0 : 8; ctx.stroke(); ctx.shadowBlur = 0;
      }
      if (pr && pr.pos) {
        const q = this._p(pr.pos[0], pr.pos[1], pr.pos[2], {});
        if (q.d >= 4) {
          const pulse = (this.t * 1.2) % 1;
          ctx.strokeStyle = 'rgba(39,211,238,' + (0.7 * (1 - pulse)).toFixed(2) + ')'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(q.x, q.y, 8 + pulse * 22, 0, 6.2832); ctx.stroke();
          if (pr.heading != null) {
            const hr = (pr.heading * Math.PI) / 180, ahead = this._p(pr.pos[0] + Math.sin(hr) * 9, pr.pos[1], pr.pos[2] + Math.cos(hr) * 9, {});
            ctx.strokeStyle = '#27d3ee'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(ahead.x, ahead.y); ctx.stroke();
          }
          ctx.fillStyle = pr.stale ? '#7d8da0' : '#27d3ee'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.2;
          ctx.beginPath(); ctx.arc(q.x, q.y, 7, 0, 6.2832); ctx.fill(); ctx.stroke();
          pill(ctx, pr.stale ? 'PROBE · LINK LOST' : 'PROBE', q.x, q.y - 16, pr.stale ? '#ff4d5e' : '#27d3ee', 1, true);
        }
      }
      if (this.walker) {
        const q = this._p(this.walker[0], this.walker[1], this.walker[2], {});
        ctx.fillStyle = '#34e0a1'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(q.x, q.y, 8, 0, 6.2832); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = 'rgba(52,224,161,.6)'; ctx.beginPath(); ctx.arc(q.x, q.y, 14 + 3 * Math.sin(this.t * 6), 0, 6.2832); ctx.stroke();
      }
    }

    _selection(ctx) {
      const s = this.selected; if (!s) return;
      if (s.type === 'edge') {
        const e = this.cave.edgeMap.get(s.id); if (!e) return;
        const pa = this.P[+e.a.slice(1)], pb = this.P[+e.b.slice(1)];
        ctx.strokeStyle = '#ffb020'; ctx.lineWidth = Math.max(3, e.width * (pa.s + pb.s) * 0.2); ctx.setLineDash([3, 5]); ctx.lineCap = 'round'; line(ctx, pa, pb); ctx.setLineDash([]);
      } else if (s.type === 'node') {
        const i = +s.id.slice(1), p = this.P[i]; if (!p) return;
        ctx.strokeStyle = '#ffb020'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, 13 + 2 * Math.sin(this.t * 5), 0, 6.2832); ctx.stroke();
      }
    }

    _compass(ctx) {
      const cx = this.w - 46, cy = 52, r = 22;
      ctx.save(); ctx.translate(cx, cy);
      ctx.fillStyle = 'rgba(6,10,15,.65)'; ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.2832); ctx.fill(); ctx.stroke();
      // screen direction of true north (world +z)
      let ux = this.sY, uy = -this.cY * this.sP;
      const len = Math.hypot(ux, uy);
      if (len < 0.12) { ux = 0; uy = -1; } else { ux /= len; uy /= len; }
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-ux * (r - 8), -uy * (r - 8)); ctx.stroke();
      ctx.strokeStyle = '#ff4d5e'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(ux * (r - 6), uy * (r - 6)); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '700 10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('N', ux * (r + 10), uy * (r + 10)); ctx.restore(); ctx.textBaseline = 'alphabetic';
    }
  }

  /* ---------- helpers ---------- */
  function line(ctx, a, b) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  function segDist2(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; t = clamp(t, 0, 1);
    return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
  }
  function pill(ctx, text, x, y, color, alpha, big) {
    ctx.font = (big ? '700 12px' : '600 10.5px') + ' system-ui, -apple-system, "Segoe UI", sans-serif';
    const w = ctx.measureText(text).width + 12, h = big ? 20 : 17;
    ctx.globalAlpha = Math.min(1, alpha + 0.1);
    ctx.fillStyle = 'rgba(5,8,12,.82)'; ctx.strokeStyle = color; ctx.lineWidth = 1;
    roundRect(ctx, x - w / 2, y - h / 2 - 2, w, h, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y - 1);
    ctx.textBaseline = 'alphabetic'; ctx.globalAlpha = 1;
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function polyPts(rt, cave) {
    if (rt._pts) return rt._pts;
    const pts = [];
    if (rt.lead) pts.push([rt.lead.point.x, rt.lead.point.y, rt.lead.point.z]);
    rt.nodes.forEach((id) => { const n = cave.nodeMap.get(id); pts.push([n.x, n.y, n.z]); });
    rt._pts = pts; return pts;
  }

  R.CaveView = CaveView;
  R.LEVEL_COLORS = LEVEL_COLORS;
})(globalThis);
