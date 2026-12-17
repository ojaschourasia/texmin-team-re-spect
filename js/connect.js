/* TEXMIN · Team Re-spect — probe link manager
 * Transports: Web Serial (USB Arduino / ESP32 / HC-05 via USB-TTL), Web Bluetooth LE (HM-10, ESP32 NUS),
 *             WebSocket (ESP32 / Wi-Fi bridge on a LOCAL network — no internet needed), Simulator.
 * Everything arrives as text lines and is fed to Telemetry.ingestLine().
 */
(function (g) {
  'use strict';
  const R = (g.Respect = g.Respect || {});

  const NUS = '6e400001-b5a3-f393-e0a9-e50e24dcca9e', NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e', NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
  const HM = '0000ffe0-0000-1000-8000-00805f9b34fb', HM_CH = '0000ffe1-0000-1000-8000-00805f9b34fb';

  class Link {
    constructor(telemetry, simulator) {
      this.tel = telemetry; this.sim = simulator;
      this.handlers = {}; this.state = 'disconnected'; this.via = ''; this.detail = '';
      this.lines = []; this.buf = ''; this._writer = null; this._chars = null;
    }
    on(e, f) { (this.handlers[e] = this.handlers[e] || []).push(f); return this; }
    emit(e, a) { (this.handlers[e] || []).forEach((f) => { try { f(a); } catch (x) { console.error(x); } }); }

    support() {
      return {
        serial: !!(g.navigator && navigator.serial), ble: !!(g.navigator && navigator.bluetooth),
        ws: typeof WebSocket !== 'undefined', secure: g.isSecureContext !== false
      };
    }

    _set(state, via, detail) {
      this.state = state; if (via != null) this.via = via; this.detail = detail || '';
      this.emit('status', { state: this.state, via: this.via, detail: this.detail });
    }
    log(dir, text) {
      const l = { ts: Date.now(), dir, text };
      this.lines.push(l); if (this.lines.length > 300) this.lines.shift();
      this.emit('line', l);
    }
    _feed(chunk, via) {
      this.buf += chunk;
      if (this.buf.length > 20000) this.buf = this.buf.slice(-2000);
      let i;
      while ((i = this.buf.search(/\r?\n/)) >= 0) {
        const line = this.buf.slice(0, i); this.buf = this.buf.slice(i).replace(/^\r?\n/, '');
        if (!line.trim()) continue;
        const parsed = this.tel.ingestLine(line, via);
        this.log(parsed ? 'rx' : 'rx?', line);
      }
    }

    /* ---------- Web Serial ---------- */
    async connectSerial(baud) {
      if (!navigator.serial) throw new Error('Web Serial is not available in this browser. Use Chrome or Edge (desktop or Android), opened from http://localhost or https.');
      await this.disconnect();
      this._set('connecting', 'USB serial', 'choose a port…');
      let port;
      try { port = await navigator.serial.requestPort(); }
      catch (e) { this._set('disconnected', '', ''); throw new Error('No port selected.'); }
      try { await port.open({ baudRate: baud || 115200 }); }
      catch (e) { this._set('error', 'USB serial', e.message); throw new Error('Could not open the port: ' + e.message + ' (is another program, e.g. the Arduino Serial Monitor, using it?)'); }
      this._port = port;
      const dec = new TextDecoderStream();
      this._closedRead = port.readable.pipeTo(dec.writable).catch(() => {});
      this._reader = dec.readable.getReader();
      const enc = new TextEncoderStream();
      this._closedWrite = enc.readable.pipeTo(port.writable).catch(() => {});
      this._writer = enc.writable.getWriter();
      this._set('connected', 'USB serial', (baud || 115200) + ' baud');
      this.tel.clear();
      (async () => {
        try {
          for (;;) { const { value, done } = await this._reader.read(); if (done) break; if (value) this._feed(value, 'serial'); }
        } catch (e) { this.log('err', e.message); }
        if (this.via === 'USB serial' && this.state === 'connected') { this._set('disconnected', '', 'device unplugged or closed'); this._cleanupSerial(); }
      })();
      this._kind = 'serial';
    }
    async _cleanupSerial() {
      try { if (this._reader) { await this._reader.cancel().catch(() => {}); } } catch (e) { /* */ }
      try { if (this._writer) { await this._writer.close().catch(() => {}); } } catch (e) { /* */ }
      try { await this._closedRead; await this._closedWrite; } catch (e) { /* */ }
      try { if (this._port) await this._port.close(); } catch (e) { /* */ }
      this._reader = this._writer = this._port = null;
    }

    /* ---------- Web Bluetooth LE ---------- */
    async connectBLE() {
      if (!navigator.bluetooth) throw new Error('Web Bluetooth is not available. Use Chrome/Edge (Android, Windows, macOS, ChromeOS) over http://localhost or https. Classic HC-05 modules are NOT supported by browsers: use an HM-10 / ESP32 BLE or the USB cable.');
      await this.disconnect();
      this._set('connecting', 'Bluetooth LE', 'choose a device…');
      let dev;
      try { dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [NUS, HM] }); }
      catch (e) { this._set('disconnected', '', ''); throw new Error('No device selected.'); }
      try {
        const server = await dev.gatt.connect();
        let svc, tx, rx;
        try { svc = await server.getPrimaryService(NUS); tx = await svc.getCharacteristic(NUS_TX); rx = await svc.getCharacteristic(NUS_RX); }
        catch (e) { svc = await server.getPrimaryService(HM); tx = rx = await svc.getCharacteristic(HM_CH); }
        await tx.startNotifications();
        const td = new TextDecoder();
        tx.addEventListener('characteristicvaluechanged', (ev) => this._feed(td.decode(ev.target.value), 'ble'));
        this._ble = { dev, rx };
        dev.addEventListener('gattserverdisconnected', () => { if (this._kind === 'ble') { this._set('disconnected', '', 'Bluetooth link dropped'); this._kind = null; } });
        this._kind = 'ble';
        this._set('connected', 'Bluetooth LE', dev.name || 'BLE device');
        this.tel.clear();
      } catch (e) {
        this._set('error', 'Bluetooth LE', e.message);
        throw new Error('Connected to the device but no serial service was found (' + e.message + '). Expected Nordic UART (6E400001…) or HM-10 (FFE0).');
      }
    }

    /* ---------- WebSocket ---------- */
    connectWS(url) {
      return new Promise((resolve, reject) => {
        this.disconnect().then(() => {
          if (!/^wss?:\/\//i.test(url)) return reject(new Error('Use a ws:// address, e.g. ws://192.168.4.1:81'));
          this._set('connecting', 'Wi-Fi WebSocket', url);
          let ws;
          try { ws = new WebSocket(url); } catch (e) { this._set('error', 'Wi-Fi WebSocket', e.message); return reject(e); }
          const timer = setTimeout(() => { try { ws.close(); } catch (e) { /* */ } }, 8000);
          ws.onopen = () => { clearTimeout(timer); this._ws = ws; this._kind = 'ws'; this._set('connected', 'Wi-Fi WebSocket', url); this.tel.clear(); resolve(); };
          ws.onmessage = (ev) => { if (typeof ev.data === 'string') this._feed(ev.data.endsWith('\n') ? ev.data : ev.data + '\n', 'ws'); };
          ws.onerror = () => { clearTimeout(timer); if (this.state === 'connecting') { this._set('error', 'Wi-Fi WebSocket', 'cannot reach ' + url); reject(new Error('Cannot reach ' + url + '. Join the probe\'s Wi-Fi network first. If this page is served over https the browser blocks ws:// — open it from http://localhost instead.')); } };
          ws.onclose = () => { clearTimeout(timer); if (this._kind === 'ws') { this._kind = null; this._ws = null; this._set('disconnected', '', 'socket closed'); } };
        });
      });
    }

    /* ---------- Simulator ---------- */
    startSim(mult) {
      this.disconnect().then(() => {
        this.tel.clear();
        this.sim.mult = mult || 5; this.sim.start({ mult: mult || 5 });
        this._kind = 'sim';
        this._set('connected', 'Simulator', '×' + this.sim.mult + ' speed');
      });
    }
    setSimSpeed(m) { this.sim.mult = m; if (this._kind === 'sim') this._set('connected', 'Simulator', '×' + m + ' speed'); }

    /* ---------- common ---------- */
    async send(text) {
      const line = text.endsWith('\n') ? text : text + '\n';
      if (this._kind === 'serial' && this._writer) await this._writer.write(line);
      else if (this._kind === 'ble' && this._ble) {
        const data = new TextEncoder().encode(line);
        for (let i = 0; i < data.length; i += 20) {
          const part = data.slice(i, i + 20);
          if (this._ble.rx.writeValueWithoutResponse) await this._ble.rx.writeValueWithoutResponse(part); else await this._ble.rx.writeValue(part);
        }
      } else if (this._kind === 'ws' && this._ws) this._ws.send(line);
      else if (this._kind === 'sim') { this.log('tx', text); this.log('rx', '(simulator ignores commands)'); return; }
      else throw new Error('Not connected.');
      this.log('tx', text);
    }

    async disconnect() {
      const k = this._kind; this._kind = null;
      if (k === 'sim') this.sim.stop();
      if (k === 'serial') { this.via = ''; await this._cleanupSerial(); }
      if (k === 'ble' && this._ble) { try { this._ble.dev.gatt.disconnect(); } catch (e) { /* */ } this._ble = null; }
      if (k === 'ws' && this._ws) { try { this._ws.close(); } catch (e) { /* */ } this._ws = null; }
      this.buf = '';
      if (this.state !== 'disconnected') this._set('disconnected', '', '');
    }
  }

  R.Link = Link;
})(globalThis);
