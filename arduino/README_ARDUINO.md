# Connecting an Arduino / ESP32 probe to the Re-spect website

The website needs **one text line per reading** (JSON or `key=value`). Any microcontroller that can print that can be tracked.

```
{"d":12.4,"h":87,"p":-6.5,"ch4":0.35,"co":6,"o2":20.8,"h2s":0,"tmp":27.5,"hum":81,"bat":92}
```

| field | meaning |
|---|---|
| `d` | distance travelled in metres, cumulative (wheel encoder). **Power the probe on at the portal** so `d = 0` there. |
| `h` | compass heading in degrees (0 = north, clockwise) |
| `p` | pitch in degrees (+ up / − down) – lets the tracker tell a decline from a level drift |
| `n` | optional beacon/RFID tag = junction id shown in the website (e.g. `N12`). Re-anchors the position and removes dead-reckoning drift. Send it when the probe passes a tag. |
| `x`,`y`,`z` | optional absolute position (m) if your probe has its own localisation |
| `ch4` `co` `o2` `h2s` `tmp` `hum` `bat` `rssi` | % vol · ppm · % vol · ppm · °C · %RH · % · dBm |

## Three ways to link it (no internet needed for any of them)

1. **USB cable (easiest)** – flash `respect_probe/respect_probe.ino`, open the website from `http://localhost:8080` in Chrome/Edge, *Probe Link → Connect USB*, pick the port. Close the Arduino Serial Monitor first (only one program can own the port).
2. **Bluetooth LE** – an HM-10 (or ESP32 BLE with the Nordic UART service) on the probe, *Probe Link → Scan & connect*. Classic Bluetooth modules (HC-05/HC-06) cannot be used directly from a browser; use them with a USB-TTL adapter on a laptop, or swap to HM-10.
3. **Wi-Fi** – ESP32 / ESP8266 running a WebSocket server (e.g. `ws://192.168.4.1:81`, library *WebSockets* by Markus Sattler) that sends the same lines. Join the probe's Wi-Fi, then *Probe Link → Wi-Fi*.

> Underground, radio range is very short. For real depth use a tethered serial/Ethernet cable, a leaky-feeder / LoRa relay, or store-and-forward logging and upload when the probe returns. The website treats any of those as just "lines of text".

## Wiring used by the sketch (Arduino Nano / Uno)

| Part | Pin |
|---|---|
| MQ-4 (methane) | A0 |
| MQ-7 (CO) | A1 |
| MQ-136 / H₂S sensor | A2 |
| O₂ cell + amplifier | A3 |
| Battery divider | A6 (Nano) – change on Uno |
| DHT22 | D2 |
| Wheel encoder | D3 (interrupt) |
| Headlamp MOSFET | D4 |
| L298N: ENA IN1 IN2 / ENB IN3 IN4 | D5 D6 D7 / D9 D8 D12 |
| HM-10 TX → D10, RX ← D11 (3.3 V divider!) | D10 / D11 |
| QMC5883L compass + MPU6050 | I²C A4 (SDA) / A5 (SCL) |

Libraries: *DHT sensor library* (Adafruit) + *Adafruit Unified Sensor*.

## Calibrate before trusting any number
* Every constant marked `CALIBRATE` in the sketch (encoder pulses, wheel size, R0 of each MQ sensor, magnetometer min/max, declination).
* MQ sensors need ≥ 24 h burn-in and 1–3 min warm-up each power-on, and are cross-sensitive. They are **not certified gas detectors**.
* A motor + battery probe is an ignition source: in methane-prone mines it must be an intrinsically-safe / flameproof design. This repository is a research prototype.

## Testing without hardware
*Probe Link → Start simulator* feeds the identical pipeline. You can also type lines into a serial terminal and watch them appear in the **Console** panel.
