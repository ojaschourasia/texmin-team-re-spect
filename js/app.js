/* TEXMIN · Team Re-spect — application wiring */
(function () {
  'use strict';
  const R = Respect;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem('respect.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('respect.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  };
  const fmt = (v, d) => (v == null || !Number.isFinite(v) ? '—' : (+v).toFixed(d == null ? 1 : d));
  const ZNAME = { gas: 'Gas', water: 'Water', collapse: 'Collapse', heat: 'Heat' };
  const ZCOL = { gas: '#ffbe28', water: '#3c96ff', collapse: '#ff5a46', heat: '#ff781e' };

  /* ---------- state ---------- */
  const S = {
    mine: null, cave: null, variant: 0, mode: 'safe', tool: 'select', hz: 'gas',
    start: null, startLabel: null, routes: [], active: 0, refuge: false, lastStart: null, flying: false, page: 'dashboard', sw: false
  };
  const tel = new R.Telemetry();
  const sim = new R.Simulator(() => S.cave, (s, via) => { tel.ingest(s, via); link.log('rx', JSON.stringify(s)); });
  const link = new R.Link(tel, sim);
  let tracker = null, view = null;

  /* ---------- toast ---------- */
  let toastT;
  function toast(msg, kind) {
    const t = $('#caveToast'); if (!t) return;
    t.textContent = msg; t.hidden = false; t.className = 'toast ' + (kind || '');
    clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3600);
  }

  /* ---------- mine loading ---------- */
  function loadMine(id, variant, silent) {
    const mine = R.MINES.find((m) => m.id === id) || R.MINES[0];
    S.mine = mine; S.variant = variant || 0;
    store.set('mine', mine.id); store.set('variant', S.variant);
    adoptCave(R.Cave.buildCave(mine, S.variant));
    if (!silent) toast('Loaded ' + mine.name);
  }

  function adoptCave(cave) {
    S.cave = cave; S.start = null; S.routes = []; S.active = 0; S.lastStart = null; S.refuge = false;
    if (view) view.stopFly(false);
    tracker = new R.ProbeTracker(cave);
    if (sim.running) sim.reset();
    tel.clear();
    if (view) { view.setCave(cave); view.setRoutes([]); }
    renderAll();
    pushProbe();
  }

  /* ---------- selects, mine grid ---------- */
  function fillSelects() {
    const html = R.MINES.map((m) => '<option value="' + m.id + '">' + esc(m.name) + ' — ' + esc(m.state) + '</option>').join('') + '<option value="import" disabled hidden>Imported survey</option>';
    ['#mineSelect', '#mineSelect2'].forEach((sel) => {
      const el = $(sel); el.innerHTML = html;
      el.addEventListener('change', () => { loadMine(el.value, 0); });
    });
    $('#mineCount').textContent = '(' + R.MINES.length + ' available)';
  }
  let mineralFilter = 'All';
  function renderMineGrid() {
    const minerals = ['All'].concat([...new Set(R.MINES.map((m) => m.mineral))]);
    $('#mineralChips').innerHTML = minerals.map((m) => '<button type="button" class="chip' + (m === mineralFilter ? ' on' : '') + '" data-m="' + esc(m) + '">' + esc(m) + '</button>').join('');
    $$('#mineralChips .chip').forEach((b) => b.addEventListener('click', () => { mineralFilter = b.dataset.m; renderMineGrid(); }));
    const q = ($('#mineSearch').value || '').toLowerCase().trim();
    const list = R.MINES.filter((m) => (mineralFilter === 'All' || m.mineral === mineralFilter) && (!q || (m.name + ' ' + m.state + ' ' + m.mineral).toLowerCase().includes(q)));
    $('#mineGrid').innerHTML = list.length ? list.map((m) => {
      const col = R.MINERAL_COLORS[m.mineral] || '#9aa7b5', on = S.mine && S.mine.id === m.id && S.cave && S.cave.source !== 'import';
      return '<button type="button" class="mine-card' + (on ? ' on' : '') + '" data-id="' + m.id + '"><span class="mc-top"><i style="background:' + col + '"></i><b>' + esc(m.mineral) + '</b><small>' + esc(m.state) + '</small></span><strong>' + esc(m.name) + '</strong><span class="mc-meta">' + m.levels + ' level' + (m.levels > 1 ? 's' : '') + ' · ~' + m.depth + ' m · ' + ({ drift: 'drifts & stopes', grid: 'room-and-pillar', seam: 'narrow seam' })[m.style] + '</span></button>';
    }).join('') : '<p class="muted">No mines match.</p>';
    $$('#mineGrid .mine-card').forEach((b) => b.addEventListener('click', () => {
      loadMine(b.dataset.id, 0); window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
  }

  /* ---------- rendering of static UI ---------- */
  function renderAll() {
    const c = S.cave, m = S.mine;
    const isImport = c.source === 'import';
    ['#mineSelect', '#mineSelect2'].forEach((sel) => { const el = $(sel); if (!isImport) el.value = m.id; });
    $('#mineMeta').innerHTML = '<span><i style="background:' + (R.MINERAL_COLORS[c.mine.mineral] || '#9aa7b5') + '"></i>' + esc(c.mine.mineral) + '</span><span>' + esc(c.mine.state) + '</span><span>' + c.stats.exits + ' exits</span><span>' + c.stats.length + ' m of tunnels</span>';
    $('#posterMine').textContent = c.name;
    $('#caveTitle').textContent = c.name;
    $('#caveSub').textContent = (c.mine.state !== '—' ? c.mine.state + ' · ' : '') + c.mine.mineral + (c.variant ? ' · layout #' + (c.variant + 1) : '');
    $('#caveStats').innerHTML = [['Levels', c.levels.length - 1], ['Junctions', c.stats.nodes], ['Tunnels', c.stats.edges], ['Length', c.stats.length + ' m'], ['Depth', c.stats.depth + ' m'], ['Exits', c.stats.exits]]
      .map((x) => '<div><b>' + x[1] + '</b><small>' + x[0] + '</small></div>').join('');
    $('#mineNote').textContent = (c.mine.note || '') + (c.source === 'generated' ? ' Layout is an illustrative, procedurally generated model — not an official survey.' : '');
    renderLevelChips(); renderHazards(); renderStart(); renderRouteResults(); renderMineGrid(); renderSelInfo();
    refreshDashboard(true);
  }

  function renderLevelChips() {
    const c = S.cave;
    $('#levelChips').innerHTML = '<button type="button" class="on" data-l="all">All levels</button>' +
      c.levels.map((l) => '<button type="button" data-l="' + l.n + '" style="--c:rgb(' + (l.n === 0 ? '94,234,212' : R.LEVEL_COLORS[(l.n - 1) % R.LEVEL_COLORS.length].join(',')) + ')">' + (l.n === 0 ? 'Surface' : 'L' + l.n + ' <small>' + l.y + ' m</small>') + '</button>').join('');
    $$('#levelChips button').forEach((b) => b.addEventListener('click', () => {
      $$('#levelChips button').forEach((x) => x.classList.toggle('on', x === b));
      view.setFilterLevel(b.dataset.l === 'all' ? null : +b.dataset.l);
    }));
  }

  function renderHazards() {
    const c = S.cave;
    $('#hazCount').textContent = c.zones.length;
    $('#hazList').innerHTML = c.zones.length ? c.zones.map((z) => '<li><i style="background:' + (ZCOL[z.type] || '#fff') + '"></i><span><b>' + esc(z.name) + '</b><small>' + (z.source === 'probe' ? 'sensed by probe' : z.source === 'user' ? 'added by you' : 'survey') + ' · r ' + Math.round(z.r) + ' m · ' + Math.round(z.sev * 100) + '%</small></span><button type="button" data-z="' + z.id + '" aria-label="Remove hazard">✕</button></li>').join('') : '<li class="muted">No hazards marked.</li>';
    $$('#hazList button').forEach((b) => b.addEventListener('click', () => { R.Cave.removeZone(S.cave, b.dataset.z); afterMapChange(); }));
  }

  function renderStart() {
    $('#startLabel').textContent = S.start ? S.cave.nodeMap.get(S.start).name : '— tap a junction on the map —';
  }

  /* ---------- selection info + tools ---------- */
  let selection = null;
  function setSelection(sel) { selection = sel; view && view.setSelected(sel); renderSelInfo(); }
  function describe(hit) {
    const c = S.cave; if (!hit) return '';
    if (hit.type === 'node') {
      const n = c.nodeMap.get(hit.id);
      return n.name + ' · ' + (n.level > 0 ? 'Level ' + n.level + ' (' + Math.round(n.y) + ' m)' : 'Surface');
    }
    if (hit.type === 'edge') {
      const e = c.edgeMap.get(hit.id);
      return ({ drift: 'Drift', ramp: 'Decline', shaft: 'Shaft / ladderway' })[e.kind] + ' · ' + Math.round(e.len) + ' m' + (e.h > 0 ? ' · hazard ' + Math.round(e.h * 100) + '%' : '') + (e.blocked ? ' · BLOCKED' : '');
    }
    const z = c.zones.find((q) => q.id === hit.id);
    return z ? z.name + ' · r ' + Math.round(z.r) + ' m' : '';
  }
  function renderSelInfo() {
    const box = $('#selInfo'), c = S.cave;
    if (!selection) { box.textContent = 'Nothing selected.'; return; }
    if (selection.type === 'node') {
      const n = c.nodeMap.get(selection.id); if (!n) { box.textContent = 'Nothing selected.'; return; }
      const deg = c.adjMap.get(n.id).length;
      box.innerHTML = '<b>' + esc(n.name) + '</b><span>' + (n.exit ? 'Exit to surface' : n.type === 'refuge' ? 'Refuge chamber' : n.type) + ' · ' + (n.level > 0 ? 'Level ' + n.level : 'Surface') + ' · depth ' + Math.max(0, Math.round(-n.y)) + ' m · ' + deg + ' tunnel' + (deg > 1 ? 's' : '') + '</span><span class="muted">ID ' + n.id + ' — use as beacon tag <code>"n":"' + n.id + '"</code></span>';
    } else if (selection.type === 'edge') {
      const e = c.edgeMap.get(selection.id); if (!e) return;
      box.innerHTML = '<b>' + ({ drift: 'Drift', ramp: 'Decline', shaft: 'Shaft ladderway' })[e.kind] + ' ' + esc(c.nodeMap.get(e.a).name) + ' ↔ ' + esc(c.nodeMap.get(e.b).name) + '</b><span>' + Math.round(e.len) + ' m · width ' + e.width.toFixed(1) + ' m · hazard ' + Math.round((e.h || 0) * 100) + '%' + (e.blocked ? ' · <b class="bad">BLOCKED</b>' : '') + '</span>';
    } else {
      const z = c.zones.find((q) => q.id === selection.id); if (!z) return;
      box.innerHTML = '<b>' + esc(z.name) + '</b><span>' + ZNAME[z.type] + ' · radius ' + Math.round(z.r) + ' m · severity ' + Math.round(z.sev * 100) + '% · ' + (z.source === 'probe' ? 'sensed by probe' : z.source === 'user' ? 'added by you' : 'from survey') + '</span><button class="btn small" type="button" id="selRemove">Remove hazard</button>';
      $('#selRemove').addEventListener('click', () => { R.Cave.removeZone(c, z.id); setSelection(null); afterMapChange(); });
    }
  }

  const TOOL_HELP = {
    select: 'Tap a junction to use it as the route start. Tap a tunnel to inspect it.',
    block: 'Tap a tunnel to block / unblock it (collapse, fire, flooding). Routes avoid blocked tunnels.',
    hazard: 'Tap a junction or tunnel to drop a hazard zone there. Choose the hazard type above.',
    probe: 'Tap a junction to place the probe manually (no hardware needed) — useful for demos.'
  };
  function setTool(t) {
    S.tool = t;
    $$('#toolSeg button').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
    $('#hazardTypes').hidden = t !== 'hazard';
    $('#toolHelp').textContent = TOOL_HELP[t];
  }

  function onPick(hit) {
    if (!hit) { setSelection(null); return; }
    const c = S.cave;
    if (S.tool === 'select') {
      setSelection(hit);
      if (hit.type === 'node') { S.start = hit.id; renderStart(); toast('Start: ' + c.nodeMap.get(hit.id).name); }
    } else if (S.tool === 'block') {
      if (hit.type === 'edge') {
        const e = c.edgeMap.get(hit.id); e.blocked = !e.blocked; setSelection(hit); afterMapChange();
        toast(e.blocked ? 'Tunnel blocked' : 'Tunnel reopened', e.blocked ? 'bad' : '');
      } else toast('Tap a tunnel to block it');
    } else if (S.tool === 'hazard') {
      let p;
      if (hit.type === 'node') p = c.nodeMap.get(hit.id);
      else if (hit.type === 'edge') { const e = c.edgeMap.get(hit.id), A = c.nodeMap.get(e.a), B = c.nodeMap.get(e.b); p = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, z: (A.z + B.z) / 2 }; }
      else return;
      R.Cave.addZone(c, { type: S.hz, x: p.x, y: p.y, z: p.z, r: 24, sev: 0.9, source: 'user' });
      afterMapChange(); toast(ZNAME[S.hz] + ' hazard added');
    } else if (S.tool === 'probe') {
      if (hit.type === 'node' && tracker.snapNode(hit.id)) { pushProbe(); refreshDashboard(true); toast('Probe placed at ' + c.nodeMap.get(hit.id).name); }
    }
  }

  function afterMapChange() {
    R.Cave.recomputeHazards(S.cave);
    renderHazards(); renderSelInfo();
    if (S.lastStart) computeRoutes(S.lastStart, true);
    view.invalidate(); refreshDashboard(true);
  }

  /* ---------- routing ---------- */
  function computeRoutes(start, keep) {
    const c = S.cave;
    S.lastStart = start;
    let routes = R.Router.planExits(c, start, { mode: S.mode });
    S.refuge = false;
    if (!routes.length) { routes = R.Router.planRefuge(c, start, { mode: S.mode }); S.refuge = routes.length > 0; }
    if (routes.length && !S.refuge) {
      const alt = R.Router.planAlternate(c, start, routes[0], { mode: S.mode });
      if (alt) { alt.alt = true; routes.push(alt); }
    }
    S.routes = routes;
    if (!keep || S.active >= routes.length) S.active = 0;
    if (view.fly) view.stopFly(false);
    renderRouteResults(); showActive(); return routes;
  }

  function routeBadge(r) {
    return r.maxH >= 0.7 ? '<span class="badge bad">passes hazard</span>' : r.maxH >= 0.3 ? '<span class="badge warn">near hazard</span>' : '<span class="badge ok">clear</span>';
  }
  function renderRouteResults() {
    const el = $('#routeResults');
    if (!S.lastStart) { el.innerHTML = '<p class="muted">Pick a start (tap a junction, or use “From probe”), then press <b>Find safe exit</b>.</p>'; $('#routeDetail').hidden = true; return; }
    if (!S.routes.length) {
      el.innerHTML = '<div class="alert-box bad"><b>No route out found.</b> Every exit is blocked or cut off from this point. Reopen a tunnel or choose another start.</div>'; $('#routeDetail').hidden = true; return;
    }
    el.innerHTML = (S.refuge ? '<div class="alert-box warn"><b>No exit reachable.</b> Showing the nearest refuge chambers instead — shelter there and call for rescue.</div>' : '') +
      S.routes.map((r, i) => '<button type="button" class="route-item' + (i === S.active ? ' on' : '') + '" data-i="' + i + '"><span class="ri-top"><b>' + (r.alt ? 'Alternate path' : (i === 0 ? 'Best · ' : '') + esc(r.targetName)) + '</b>' + routeBadge(r) + '</span><span class="ri-meta">' + (r.alt ? '→ ' + esc(r.targetName) + ' · ' : '') + Math.round(r.length) + ' m · ' + R.Router.formatTime(r.time) + (r.climb > 1 ? ' · ↑' + Math.round(r.climb) + ' m' : '') + '</span></button>').join('');
    $$('#routeResults .route-item').forEach((b) => b.addEventListener('click', () => { S.active = +b.dataset.i; renderRouteResults(); showActive(); }));
  }

  function showActive() {
    const r = S.routes[S.active];
    $('#routeDetail').hidden = !r;
    if (view) view.setRoutes(r ? [r] : [], 0);
    if (!r) return;
    $('#routeSummary').innerHTML = '<div><b>' + Math.round(r.length) + ' m</b><small>distance</small></div><div><b>' + R.Router.formatTime(r.time) + '</b><small>est. walking time</small></div><div><b>' + Math.round(r.maxH * 100) + '%</b><small>peak hazard</small></div><div><b>' + Math.round(r.climb) + ' m</b><small>total climb</small></div>';
    $('#routeSteps').innerHTML = r.steps.map((s, i) => '<li data-i="' + i + '"' + (s.final ? ' class="final"' : '') + '><span class="si">' + s.icon + '</span><span class="st">' + esc(s.text) + '</span></li>').join('');
    $$('#routeSteps li').forEach((li) => li.addEventListener('click', () => { const s = r.steps[+li.dataset.i]; view.focusNode(s.endNode, 160); }));
  }

  function startFlight() {
    const r = S.routes[S.active]; if (!r) return;
    if (S.flying) { view.stopFly(false); return; }
    const poly = R.Router.polyline(S.cave, r);
    S.flying = true; $('#btnFly').textContent = '■ Stop navigation'; $('#navBanner').hidden = false;
    view.startFly(poly, +$('#flySpeed').value);
  }
  function onFlyProgress(s, total) {
    const r = S.routes[S.active]; if (!r) return;
    let idx = 0; r.steps.forEach((st, i) => { if (st.startDist <= s + 0.01) idx = i; });
    const st = r.steps[idx], next = r.steps[Math.min(idx + 1, r.steps.length - 1)];
    const toGo = Math.max(0, total - s);
    $('#nbIcon').textContent = st.icon; $('#nbText').textContent = st.text;
    $('#nbSub').textContent = Math.round(toGo) + ' m to exit · ≈ ' + R.Router.formatTime(r.time * (toGo / (total || 1))) + (next && next !== st ? ' · next: ' + next.text.slice(0, 48) + (next.text.length > 48 ? '…' : '') : '');
    $$('#routeSteps li').forEach((li, i) => li.classList.toggle('now', i === idx));
  }
  function onFlyEnd(done) {
    S.flying = false; $('#btnFly').textContent = '▶ Start navigation (3D)';
    $$('#routeSteps li').forEach((li) => li.classList.remove('now'));
    if (done) { $('#nbIcon').textContent = '✔'; $('#nbText').textContent = 'You are out — exit reached'; $('#nbSub').textContent = ''; setTimeout(() => { if (!S.flying) $('#navBanner').hidden = true; }, 3500); }
    else $('#navBanner').hidden = true;
  }

  /* ---------- probe → view ---------- */
  function pushProbe() {
    if (!view || !tracker) return;
    const stale = link.state === 'connected' && tel.lastRx && tel.ageSec() > tel.thresholds.stale;
    view.setProbe({ pos: tracker.pos(), heading: tracker.edgeBearing(), trail: tracker.trail, stale: !!stale });
  }

  function onSample(sample) {
    const how = tracker.update(sample);
    // probe-sensed hazards
    const p = tracker.pos();
    const gasBad = ['ch4', 'co', 'h2s', 'o2'].some((k) => tel.level(k, tel.latest[k]) === 2);
    const heatBad = tel.level('tmp', tel.latest.tmp) === 2;
    [[gasBad, 'gas'], [heatBad, 'heat']].forEach(([bad, type]) => {
      if (!bad) return;
      const near = S.cave.zones.find((z) => z.source === 'probe' && z.type === type && Math.hypot(z.x - p[0], z.y - p[1], z.z - p[2]) < 18);
      if (!near) {
        R.Cave.addZone(S.cave, { type, x: p[0], y: p[1], z: p[2], r: 18, sev: 0.95, source: 'probe', name: (type === 'gas' ? 'Gas detected by probe' : 'Heat detected by probe') });
        renderHazards(); if (S.lastStart) computeRoutes(S.lastStart, true);
        if (S.page === 'cave') toast('⚠ Probe detected a ' + type + ' hazard — map updated', 'bad');
      }
    });
    pushProbe();
    scheduleUI(how);
  }
  tel.on('sample', onSample);
  tel.on('alarm', () => { scheduleUI(); });
  tel.on('clear', () => scheduleUI());

  /* ---------- throttled UI refresh ---------- */
  let uiTimer = null, exitT = 0;
  function scheduleUI() { if (uiTimer) return; uiTimer = setTimeout(() => { uiTimer = null; refreshDashboard(); if (S.page === 'link') refreshLinkPage(); }, 200); }

  function linkStateInfo() {
    if (link.state !== 'connected') return { k: 'off', t: 'Offline' };
    const age = tel.ageSec();
    if (tel.count === 0) return { k: 'wait', t: 'Waiting for data' };
    if (age > tel.thresholds.stale) return { k: 'lost', t: 'Link lost' };
    return { k: 'live', t: 'Live' };
  }

  function refreshDashboard(forceExit) {
    if (!tracker) return;
    const st = linkStateInfo(), L = tel.latest;
    const pill = $('#probeState'); pill.textContent = st.t; pill.className = 'state-pill ' + st.k;
    $('#posterState').textContent = 'PROBE ' + st.t.toUpperCase(); $('#posterLive').className = 'live ' + (st.k === 'live' ? 'on' : st.k);
    $('#dbVia').textContent = link.state === 'connected' ? link.via + (link.detail ? ' · ' + link.detail : '') : 'not connected';
    $('#dbAge').textContent = tel.lastRx ? (tel.ageSec() < 1 ? 'just now' : fmt(tel.ageSec(), 0) + ' s ago') : '—';
    const near = tracker.nearest(), p = tracker.pos();
    $('#dbPos').textContent = near.node.name + (near.d > 1 ? ' (' + Math.round(near.d) + ' m)' : '');
    $('#dbDepth').textContent = Math.max(0, Math.round(-p[1])) + ' m';
    $('#dbOdo').textContent = Math.round(tracker.odo) + ' m';
    const bat = L.bat; $('#dbBat').style.width = (bat == null ? 0 : Math.max(0, Math.min(100, bat))) + '%'; $('#dbBat').className = 'lv' + tel.level('bat', bat);
    $('#dbBatTxt').textContent = bat == null ? '—' : Math.round(bat) + '%';
    $$('#gasGrid .gas').forEach((el) => { const k = el.dataset.k, v = L[k]; el.querySelector('b').textContent = v == null ? '—' : fmt(v, k === 'ch4' || k === 'o2' ? 2 : 1); el.className = 'gas lv' + tel.level(k, v); });
    // alerts
    const al = tel.alarms.slice(0, 4);
    $('#dbAlerts').innerHTML = al.length ? al.map((a) => '<li class="lv' + a.level + '"><i></i>' + esc(a.text) + '<time>' + new Date(a.ts).toLocaleTimeString() + '</time></li>').join('') : '<li class="muted">No alerts.</li>';
    if (st.k === 'lost') pushProbe();
    // nearest exit
    const now = Date.now();
    if (forceExit || now - exitT > 2000) {
      exitT = now;
      const rs = R.Router.planExits(S.cave, tracker.routeStart(), { mode: S.mode });
      const body = $('#exitBody');
      if (rs.length) {
        const r = rs[0];
        body.innerHTML = '<div class="big">' + esc(r.targetName) + '</div><div class="kv"><span>Distance</span><b>' + Math.round(r.length) + ' m</b></div><div class="kv"><span>Walking time</span><b>' + R.Router.formatTime(r.time) + '</b></div>' + routeBadge(r);
      } else body.innerHTML = '<div class="alert-box bad"><b>No route out</b> from the probe position.</div>';
      $('#exitMode').textContent = S.mode === 'safe' ? 'safest' : 'fastest';
    }
  }

  /* ---------- Probe Link page ---------- */
  const TILES = [['ch4', 'Methane CH₄', '%', 2, '#ffbe28'], ['co', 'Carbon monoxide CO', 'ppm', 1, '#ff8a4c'], ['o2', 'Oxygen O₂', '%', 2, '#5eead4'], ['h2s', 'Hydrogen sulphide H₂S', 'ppm', 1, '#c084fc'],
    ['tmp', 'Temperature', '°C', 1, '#ff6a6a'], ['hum', 'Humidity', '%RH', 0, '#60a5fa'], ['bat', 'Battery', '%', 0, '#34e0a1'], ['rssi', 'Signal', 'dBm', 0, '#a3b1c2']];
  function buildLinkPage() {
    $('#tiles').innerHTML = TILES.map((t) => '<div class="tile" data-k="' + t[0] + '"><small>' + t[1] + '</small><b>—<u>' + t[2] + '</u></b><canvas width="180" height="40"></canvas></div>').join('');
    const sup = link.support();
    $('#supportRow').innerHTML = [['Web Serial (USB)', sup.serial], ['Web Bluetooth LE', sup.ble], ['WebSocket (Wi-Fi)', sup.ws], ['Secure context', sup.secure]]
      .map((x) => '<span class="sup ' + (x[1] ? 'ok' : 'no') + '">' + (x[1] ? '✔' : '✖') + ' ' + x[0] + '</span>').join('');
    buildThresholds();
  }
  function buildThresholds() {
    const rows = [['ch4', 'CH₄ %', 'warn', 'danger'], ['co', 'CO ppm', 'warn', 'danger'], ['o2', 'O₂ % (low)', 'warn', 'danger'], ['h2s', 'H₂S ppm', 'warn', 'danger'], ['tmp', 'Temp °C', 'warn', 'danger'], ['bat', 'Battery % (low)', 'warn', 'danger']];
    $('#thGrid').innerHTML = '<span></span><small>Warn</small><small>Danger</small>' + rows.map((r) => '<label>' + r[1] + '</label><input type="number" step="any" data-k="' + r[0] + '" data-f="warn" value="' + tel.thresholds[r[0]].warn + '"><input type="number" step="any" data-k="' + r[0] + '" data-f="danger" value="' + tel.thresholds[r[0]].danger + '">').join('') +
      '<label>Link lost after (s)</label><input type="number" min="2" step="1" data-k="stale" value="' + tel.thresholds.stale + '"><span></span>';
    $$('#thGrid input').forEach((inp) => inp.addEventListener('change', () => {
      const v = parseFloat(inp.value); if (!Number.isFinite(v)) return;
      if (inp.dataset.k === 'stale') tel.thresholds.stale = Math.max(2, v); else tel.thresholds[inp.dataset.k][inp.dataset.f] = v;
      tel.saveThresholds(); scheduleUI();
    }));
  }

  let consoleDirty = false;
  function renderConsole() {
    if (!consoleDirty || $('#consolePause').checked) return; consoleDirty = false;
    const el = $('#console');
    el.innerHTML = link.lines.slice(-120).map((l) => '<span class="' + l.dir.replace('?', 'x') + '">' + (l.dir === 'tx' ? '→ ' : l.dir === 'rx?' ? '? ' : '← ') + esc(l.text) + '</span>').join('\n');
    el.scrollTop = el.scrollHeight;
  }

  function spark(cv, arr, color, key) {
    const c = cv.getContext('2d'), w = cv.width, h = cv.height; c.clearRect(0, 0, w, h);
    if (!arr || arr.length < 2) return;
    const a = arr.slice(-90); let lo = Math.min(...a), hi = Math.max(...a); if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
    const pad = (hi - lo) * 0.15; lo -= pad; hi += pad;
    c.beginPath(); a.forEach((v, i) => { const x = (i / (a.length - 1)) * (w - 2) + 1, y = h - 2 - ((v - lo) / (hi - lo)) * (h - 4); i ? c.lineTo(x, y) : c.moveTo(x, y); });
    c.strokeStyle = color; c.lineWidth = 1.8; c.stroke();
    c.lineTo(w, h); c.lineTo(0, h); c.closePath(); c.fillStyle = color + '22'; c.fill();
  }

  function refreshLinkPage() {
    const L = tel.latest;
    $$('#tiles .tile').forEach((el, i) => {
      const t = TILES[i], k = t[0], v = L[k];
      el.querySelector('b').firstChild.nodeValue = v == null ? '—' : fmt(v, t[3]);
      el.className = 'tile lv' + tel.level(k, v);
      spark(el.querySelector('canvas'), tel.history[k], t[4], k);
    });
    $('#telAge').textContent = tel.lastRx ? 'last packet ' + (tel.ageSec() < 1 ? 'just now' : fmt(tel.ageSec(), 0) + ' s ago') + ' · ' + tel.count + ' packets' : 'no data yet';
    const st = linkStateInfo(); const sp = $('#linkState'); sp.textContent = link.state === 'connected' ? 'Connected · ' + link.via : link.state === 'connecting' ? 'Connecting…' : link.state === 'error' ? 'Error' : 'Disconnected'; sp.className = 'state-pill ' + (link.state === 'connected' ? (st.k === 'lost' ? 'lost' : 'live') : 'off');
    $('#alarmLog').innerHTML = tel.alarms.length ? tel.alarms.slice(0, 30).map((a) => '<li class="lv' + a.level + '"><i></i>' + esc(a.text) + '<time>' + new Date(a.ts).toLocaleTimeString() + '</time></li>').join('') : '<li class="muted">No alarms yet.</li>';
    renderConsole();
  }

  function showLinkError(msg) { const e = $('#linkError'); e.textContent = msg || ''; e.hidden = !msg; }
  function bindLinkPage() {
    $('#btnSerial').addEventListener('click', async () => { showLinkError(''); try { await link.connectSerial(+$('#baud').value); } catch (e) { showLinkError(e.message); } });
    $('#btnBle').addEventListener('click', async () => { showLinkError(''); try { await link.connectBLE(); } catch (e) { showLinkError(e.message); } });
    $('#btnWs').addEventListener('click', async () => { showLinkError(''); try { await link.connectWS($('#wsUrl').value.trim()); } catch (e) { showLinkError(e.message); } });
    $('#btnSim').addEventListener('click', () => { showLinkError(''); link.startSim(+$('#simSpeed').value); });
    $('#simSpeed').addEventListener('change', () => link.setSimSpeed(+$('#simSpeed').value));
    $('#thReset').addEventListener('click', () => { tel.resetThresholds(); buildThresholds(); scheduleUI(); });
    $('#btnDisconnect').addEventListener('click', () => { link.disconnect(); });
    $('#btnResetTrack').addEventListener('click', () => { tracker.reset(); if (sim.running) sim.reset(); pushProbe(); refreshDashboard(true); toast('Probe reset to portal'); });
    $('#heroSim').addEventListener('click', () => { link.startSim(5); toast('Demo probe running'); });
    $('#sendForm').addEventListener('submit', async (e) => { e.preventDefault(); const v = $('#sendText').value.trim(); if (!v) return; try { await link.send(v); showLinkError(''); } catch (x) { showLinkError(x.message); } $('#sendText').value = ''; });
    $$('.presets button').forEach((b) => b.addEventListener('click', async () => { try { await link.send(b.dataset.cmd); showLinkError(''); } catch (x) { showLinkError(x.message); } }));
  }
  link.on('status', () => { scheduleUI(); if (S.page === 'link') refreshLinkPage(); pushProbe(); });
  link.on('line', () => { consoleDirty = true; if (S.page === 'link') { clearTimeout(link._ct); link._ct = setTimeout(renderConsole, 120); } });

  /* ---------- cave page controls ---------- */
  function bindCavePage() {
    $$('.hud-views [data-view]').forEach((b) => b.addEventListener('click', () => { $$('.hud-views [data-view]').forEach((x) => x.classList.toggle('on', x === b)); view.preset(b.dataset.view); }));
    $('#btnFit').addEventListener('click', () => view.fit());
    $$('#modeSeg button').forEach((b) => b.addEventListener('click', () => {
      S.mode = b.dataset.mode; $$('#modeSeg button').forEach((x) => x.classList.toggle('on', x === b)); store.set('mode', S.mode);
      if (S.lastStart) computeRoutes(S.lastStart); refreshDashboard(true);
    }));
    $('#btnRoute').addEventListener('click', () => {
      if (!S.start) { toast('Tap a junction on the map first (or use “From probe”).'); return; }
      computeRoutes({ node: S.start }); ensureRouteVisible();
    });
    $('#btnRouteProbe').addEventListener('click', () => { computeRoutes(tracker.routeStart()); S.start = null; renderStart(); ensureRouteVisible(); toast('Routing from the probe position'); });
    $('#btnClearRoute').addEventListener('click', () => { S.routes = []; S.lastStart = null; view.stopFly(false); renderRouteResults(); showActive(); });
    $('#btnFly').addEventListener('click', startFlight);
    $('#nbStop').addEventListener('click', () => view.stopFly(false));
    $('#flySpeed').addEventListener('change', () => view.setFlySpeed(+$('#flySpeed').value));
    $('#btnCopy').addEventListener('click', async () => { const r = S.routes[S.active]; if (!r) return; try { await navigator.clipboard.writeText(R.Router.routeToText(S.cave, r)); toast('Steps copied'); } catch (e) { toast('Copy not allowed here — use Download'); } });
    $('#btnDownload').addEventListener('click', () => { const r = S.routes[S.active]; if (r) download('safe-exit-route.txt', R.Router.routeToText(S.cave, r), 'text/plain'); });
    $$('#toolSeg button').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
    $$('#hazardTypes button').forEach((b) => b.addEventListener('click', () => { S.hz = b.dataset.hz; $$('#hazardTypes button').forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#btnClearProbeHaz').addEventListener('click', () => { S.cave.zones.filter((z) => z.source === 'probe').forEach((z) => R.Cave.removeZone(S.cave, z.id)); afterMapChange(); });
    $('#btnVariant').addEventListener('click', () => { if (S.cave.source === 'import') { toast('Imported surveys have a single layout'); return; } loadMine(S.mine.id, S.variant + 1, true); toast('New layout generated'); });
    $('#btnExport').addEventListener('click', () => download((S.cave.id || 'cave') + '-cave.json', R.Cave.exportCave(S.cave), 'application/json'));
    $('#fileImport').addEventListener('change', (e) => {
      const f = e.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => { try { const cave = R.Cave.importCave(String(rd.result)); S.mine = cave.mine; adoptCave(cave); toast('Imported ' + cave.name + ' (' + cave.nodes.length + ' junctions)'); } catch (x) { toast('Import failed: ' + x.message, 'bad'); } };
      rd.readAsText(f); e.target.value = '';
    });
    const opt = (id, k, persist) => { const el = $(id); el.checked = store.get('opt.' + k, el.checked); view.setOption(k, el.checked); el.addEventListener('change', () => { view.setOption(k, el.checked); store.set('opt.' + k, el.checked); if (k === 'lowPower') view._resize(); }); };
    opt('#optRings', 'rings'); opt('#optLabels', 'labels'); opt('#optXray', 'xray'); opt('#optFollow', 'follow'); opt('#optRotate', 'autoRotate'); opt('#optLow', 'lowPower');
    view.onPick = onPick; view.onFlyProgress = onFlyProgress; view.onFlyEnd = onFlyEnd;
    const tip = $('#hoverTip');
    view.onHover = (hit, x, y) => { if (!hit) { tip.hidden = true; return; } tip.textContent = describe(hit); tip.style.left = Math.min(x + 14, $('#caveStage').clientWidth - 220) + 'px'; tip.style.top = (y + 14) + 'px'; tip.hidden = false; };
    $('#caveCanvas').addEventListener('pointerleave', () => { tip.hidden = true; });
  }
  function ensureRouteVisible() { if (window.innerWidth < 900) $('#caveStage').scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  function download(name, text, type) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  /* ---------- navigation ---------- */
  const PAGES = ['dashboard', 'cave', 'link', 'about'];
  function route() {
    let p = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('/')[0];
    if (!PAGES.includes(p)) p = 'dashboard';
    S.page = p; document.body.dataset.page = p;
    PAGES.forEach((n) => { $('#page-' + n).hidden = n !== p; });
    $$('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === p));
    if (view) { view.setActive(p === 'cave'); if (p === 'cave') setTimeout(() => { view._resize(); view.invalidate(); }, 30); }
    if (p === 'link') refreshLinkPage();
    window.scrollTo(0, 0);
  }

  /* ---------- connectivity / PWA ---------- */
  function netStatus() {
    const on = navigator.onLine !== false, pill = $('#netPill');
    pill.className = 'net-pill ' + (on ? (S.sw ? 'ok' : 'plain') : 'off');
    $('#netText').textContent = on ? (S.sw ? 'Online · offline-ready' : 'Online') : 'Offline · still working';
  }
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; $('#btnInstall').hidden = false; });
  $('#btnInstall').addEventListener('click', async () => { if (!deferredPrompt) return; deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; $('#btnInstall').hidden = true; });
  window.addEventListener('online', netStatus); window.addEventListener('offline', netStatus);

  function registerSW() {
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) { netStatus(); return; }
    navigator.serviceWorker.register('sw.js').then((reg) => {
      const mark = () => { S.sw = true; netStatus(); };
      if (reg.active) mark();
      reg.addEventListener('updatefound', () => { const w = reg.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'activated') mark(); }); });
      navigator.serviceWorker.ready.then(mark);
    }).catch(() => netStatus());
  }

  /* ---------- boot ---------- */
  function boot() {
    fillSelects(); buildLinkPage();
    S.mode = store.get('mode', 'safe');
    $$('#modeSeg button').forEach((x) => x.classList.toggle('on', x.dataset.mode === S.mode));
    view = new R.CaveView($('#caveCanvas'));
    bindCavePage(); bindLinkPage();
    $('#mineSearch').addEventListener('input', renderMineGrid);
    loadMine(store.get('mine', 'demo'), store.get('variant', 0), true);
    window.addEventListener('hashchange', route);
    route(); netStatus(); registerSW();
    setInterval(() => { refreshDashboard(); if (S.page === 'link') refreshLinkPage(); pushProbe(); }, 1000);
    window.__respect = { S, tel, link, sim, get tracker() { return tracker; }, view, loadMine };   // handy for debugging in the console
  }
  boot();
})();
