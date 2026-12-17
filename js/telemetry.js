/* TEXMIN · Team Re-spect — telemetry store, line parser, alarm thresholds
 *
 * Probe protocol (one line per packet, JSON or key=value):
 *   {"d":12.4,"h":87,"ch4":0.35,"co":6,"o2":20.8,"h2s":0,"tmp":27.5,"hum":81,"bat":92,"rssi":-61,"n":"N12"}
 *   d    cumulative distance travelled (m, from wheel encoder)
 *   h    compass heading (deg, 0 = north, clockwise)
 *   n    optional tag/beacon id: snaps the probe to that junction (kills dead-reckoning drift)
 *   x,y,z optional absolute coordinates (m) if your probe has its own localisation
 */
(function (g) {
  'use strict';
  const R = (g.Respect = g.Respect || {});

  const ALIASES = {
    methane: 'ch4', ch4: 'ch4', co: 'co', carbon_monoxide: 'co', o2: 'o2', oxygen: 'o2', h2s: 'h2s',
    temp: 'tmp', temperature: 'tmp', tmp: 'tmp', hum: 'hum', humidity: 'hum', rh: 'hum',
    bat: 'bat', battery: 'bat', batt: 'bat', rssi: 'rssi', d: 'd', dist: 'd', distance: 'd',
    h: 'h', hdg: 'h', heading: 'h', n: 'n', node: 'n', tag: 'n', x: 'x', y: 'y', z: 'z', t: 't', p: 'p', r: 'r'
  };
  const NUMERIC = new Set(['ch4', 'co', 'o2', 'h2s', 'tmp', 'hum', 'bat', 'rssi', 'd', 'h', 'x', 'y', 'z', 't', 'p', 'r']);

  const DEFAULT_THRESHOLDS = {
    ch4: { warn: 0.75, danger: 1.25 },   // % vol
    co: { warn: 25, danger: 50 },        // ppm
    o2: { warn: 19.5, danger: 18 },      // % vol (low is bad)
    h2s: { warn: 5, danger: 10 },        // ppm
    tmp: { warn: 35, danger: 40 },       // °C
    bat: { warn: 25, danger: 10 },       // % (low is bad)
    stale: 6                              // seconds without data => link lost
  };
  const LOW_IS_BAD = new Set(['o2', 'bat']);
  const LABEL = { ch4: 'Methane (CH₄)', co: 'Carbon monoxide (CO)', o2: 'Oxygen (O₂)', h2s: 'Hydrogen sulphide (H₂S)', tmp: 'Temperature', bat: 'Battery' };
  const UNIT = { ch4: '%', co: 'ppm', o2: '%', h2s: 'ppm', tmp: '°C', hum: '%', bat: '%', rssi: 'dBm' };
  const HISTORY_KEYS = ['ch4', 'co', 'o2', 'h2s', 'tmp', 'hum', 'bat', 'rssi'];

  function parseLine(line) {
    line = String(line || '').trim();
    if (!line) return null;
    let obj = null;
    if (line[0] === '{') {
      try { obj = JSON.parse(line); } catch (e) { return null; }
    } else {
      // key=value or key:value pairs separated by , ; or whitespace
      const re = /([A-Za-z_][A-Za-z0-9_]*)\s*[=:]\s*(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|[A-Za-z0-9_\-]+)/g;
      let m; obj = {};
      while ((m = re.exec(line))) obj[m[1]] = m[2];
      if (!Object.keys(obj).length) return null;
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    const out = {};
    Object.keys(obj).forEach((k) => {
      const key = ALIASES[k.toLowerCase()];
      if (!key) return;
      if (NUMERIC.has(key)) { const v = parseFloat(obj[k]); if (Number.isFinite(v)) out[key] = v; }
      else out[key] = String(obj[k]);
    });
    return Object.keys(out).length ? out : null;
  }

  class Telemetry {
    constructor() {
      this.handlers = {};
      this.latest = {};
      this.history = {};
      HISTORY_KEYS.forEach((k) => (this.history[k] = []));
      this.lastRx = 0;
      this.count = 0;
      this.alarms = [];
      this.levels = {};
      this.thresholds = JSON.parse(JSON.stringify(DEFAULT_THRESHOLDS));
      try {
        const saved = JSON.parse(g.localStorage && g.localStorage.getItem('respect.thresholds'));
        if (saved) Object.keys(saved).forEach((k) => { if (this.thresholds[k]) Object.assign(this.thresholds[k], saved[k]); });
        if (saved && typeof saved.stale === 'number') this.thresholds.stale = saved.stale;
      } catch (e) { /* ignore */ }
    }
    on(evt, fn) { (this.handlers[evt] = this.handlers[evt] || []).push(fn); return this; }
    emit(evt, a, b) { (this.handlers[evt] || []).forEach((f) => { try { f(a, b); } catch (e) { console.error(e); } }); }

    saveThresholds() { try { g.localStorage.setItem('respect.thresholds', JSON.stringify(this.thresholds)); } catch (e) { /* ignore */ } }
    resetThresholds() { this.thresholds = JSON.parse(JSON.stringify(DEFAULT_THRESHOLDS)); this.saveThresholds(); }

    level(key, v) {
      const t = this.thresholds[key];
      if (!t || v == null || !Number.isFinite(v)) return 0;
      if (LOW_IS_BAD.has(key)) return v <= t.danger ? 2 : v <= t.warn ? 1 : 0;
      return v >= t.danger ? 2 : v >= t.warn ? 1 : 0;
    }

    ingestLine(line, via) {
      const s = parseLine(line);
      if (s) this.ingest(s, via);
      return s;
    }

    ingest(sample, via) {
      const now = Date.now();
      sample = Object.assign({}, sample, { ts: now, via: via || '' });
      this.lastRx = now; this.count++;
      Object.assign(this.latest, sample);
      HISTORY_KEYS.forEach((k) => {
        if (sample[k] != null) { const a = this.history[k]; a.push(sample[k]); if (a.length > 240) a.shift(); }
      });
      Object.keys(LABEL).forEach((k) => {
        if (sample[k] == null) return;
        const lv = this.level(k, sample[k]);
        if (lv !== (this.levels[k] || 0)) {
          this.levels[k] = lv;
          if (lv > 0) this.addAlarm(lv, LABEL[k] + ' ' + (lv === 2 ? 'DANGER' : 'warning') + ': ' + sample[k] + ' ' + UNIT[k], k);
          else this.addAlarm(0, LABEL[k] + ' back to normal (' + sample[k] + ' ' + UNIT[k] + ')', k);
        }
      });
      this.emit('sample', sample);
    }

    addAlarm(level, text, key) {
      const a = { ts: Date.now(), level, text, key };
      this.alarms.unshift(a); if (this.alarms.length > 100) this.alarms.pop();
      this.emit('alarm', a);
    }
    ageSec() { return this.lastRx ? (Date.now() - this.lastRx) / 1000 : Infinity; }
    clear() {
      this.latest = {}; this.lastRx = 0; this.count = 0; this.levels = {};
      HISTORY_KEYS.forEach((k) => (this.history[k] = []));
      this.emit('clear');
    }
  }

  R.Telemetry = Telemetry;
  R.TelemetryInfo = { parseLine, DEFAULT_THRESHOLDS, LABEL, UNIT, HISTORY_KEYS, LOW_IS_BAD };
  if (typeof module !== 'undefined') module.exports = { Telemetry, parseLine };
})(globalThis);
