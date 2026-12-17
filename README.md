# TEXMIN · IIIT Manipur — Team Re-spect
**Re-inspection in Mining Caves** · probe tracking · 3D cave model · safe-exit routing · works offline

## Run it
```
python3 serve.py          # Windows: double-click START.bat   (Linux/macOS: ./START.sh)
```
Open **http://localhost:8080** once (with or without internet). After the first load the service worker caches everything, so the site keeps working with **no connection**. `localhost` is also required for **USB (Web Serial)** and **Bluetooth** access. You can double-click `index.html` to just look around, but serial/Bluetooth and offline caching need `localhost` or https.

Best in Chrome / Edge (desktop or Android). Safari / Firefox can view everything except USB/Bluetooth probe links.

## What is inside
| Page | What it does |
|---|---|
| **Dashboard** | Your image as the default hero. *TEXMIN* top-left, *Team Re-spect* top-right. Live probe status, gas tiles, nearest safe exit, alerts, and a searchable **India mine finder** (13 underground mines incl. an IIIT Manipur demo cave). |
| **3D Cave & Routing** | Orbit / pan / zoom 3D model, level filter, plan & side views, hazard zones, blockable tunnels, probe + trail, **safest / fastest exits**, alternate path, turn-by-turn steps, refuge-chamber fallback, **3D navigation fly-through**, import / export survey JSON. |
| **Probe Link** | USB serial, Bluetooth LE, Wi-Fi WebSocket, built-in simulator. Live sparkline telemetry, console + commands, editable alarm thresholds, alarm log, protocol docs. |
| **About** | Team, mission, limits. |

## How tracking works
The probe sends cumulative distance + heading (+ pitch). The site advances along the tunnel graph and picks the branch matching the heading at each junction. A beacon tag (`"n":"N12"`) or absolute `x,y,z` re-anchors it. Dangerous gas/heat readings automatically drop a **probe-sensed hazard** on the map and routes re-plan around it.

## Folder
```
index.html  css/style.css  sw.js  manifest.webmanifest  serve.py  START.bat/.sh
js/   data · cave · router · telemetry · tracker · sim · render3d · connect · app
arduino/respect_probe/respect_probe.ino   arduino/README_ARDUINO.md
tests/test_logic.js        (node tests/test_logic.js — 53 checks)
```
No frameworks, no CDN, no external fonts or tiles.

## Honest limits
* Mine layouts are **procedurally generated illustrations** per mine type, not surveys — use *Import survey* with a real plan (JSON: `nodes[{id,x,y,z,exit?}]`, `edges[{a,b,kind}]`, optional `zones`; metres, y up, surface = 0; use *Export JSON* for a template).
* Dead-reckoning drifts; use tags/beacons at junctions for real missions.
* Hobby gas sensors are not certified; default alarm thresholds are illustrative. This prototype must not replace statutory mine safety systems or DGMS-approved emergency procedures.
* The Arduino sketch has not been run on hardware here — calibrate and test on the bench first.
