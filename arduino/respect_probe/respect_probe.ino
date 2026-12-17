/*
 * TEXMIN · IIIT Manipur — Team Re-spect
 * Mining-cave inspection probe firmware (Arduino Uno / Nano / Mega, 5 V, 16 MHz)
 *
 * Prints ONE JSON LINE per packet over USB serial (115200 baud) and, optionally, over a
 * Bluetooth module on SoftwareSerial (HM-10 BLE recommended; browsers cannot talk to classic HC-05).
 * The Re-spect website parses these lines (see "Probe Link" page).
 *
 *   {"d":12.4,"h":87,"p":-6.5,"ch4":0.35,"co":6.0,"o2":20.8,"h2s":0.0,"tmp":27.5,"hum":81,"bat":92}
 *
 * Commands accepted (one per line, from the website console or any serial terminal):
 *   FWD  REV  LEFT  RIGHT  STOP   |   SPEED 0..255   |   LIGHT 0/1   |   PING   |   TAG N12  (manual beacon)
 *
 * !!  SAFETY / HONESTY NOTE  !!
 *  - MQ-series sensors are hobby-grade, cross-sensitive and need warm-up + calibration. They are NOT certified
 *    gas detectors. For anything safety-critical use certified instruments and mine-approved (intrinsically safe)
 *    hardware. A battery-powered motor probe is an IGNITION SOURCE in a methane atmosphere; real deployment needs
 *    an intrinsically-safe / flameproof design.
 *  - All values marked CALIBRATE must be set for YOUR sensors.
 *
 * Libraries (Arduino Library Manager): "DHT sensor library" by Adafruit (+ "Adafruit Unified Sensor").
 */
#include <Wire.h>
#include <SoftwareSerial.h>
#include <DHT.h>

// ---------------- pins ----------------
const uint8_t PIN_MQ4  = A0;   // methane  (MQ-4)
const uint8_t PIN_MQ7  = A1;   // CO       (MQ-7)
const uint8_t PIN_H2S  = A2;   // H2S      (MQ-136 or similar)
const uint8_t PIN_O2   = A3;   // O2 cell via amplifier (e.g. ME2-O2 + op-amp)
const uint8_t PIN_VBAT = A6;   // battery divider (use A6 on Nano; change on Uno)
const uint8_t PIN_DHT  = 2;    // DHT22 data
const uint8_t PIN_ENC  = 3;    // wheel encoder (interrupt 1)
const uint8_t PIN_LIGHT = 4;   // headlamp MOSFET
// L298N motor driver
const uint8_t ENA = 5, IN1 = 6, IN2 = 7;      // left motor
const uint8_t ENB = 9, IN3 = 8, IN4 = 12;     // right motor
// Bluetooth (HM-10): module TX -> D10, module RX -> D11 (through a divider to 3.3 V!)
const uint8_t BT_RX = 10, BT_TX = 11;

// ---------------- calibration ----------------
const float ENC_PULSES_PER_REV = 20.0;   // CALIBRATE: slots on the encoder disc
const float WHEEL_CIRC_M       = 0.20;   // CALIBRATE: wheel circumference in metres
const float R_LOAD_KOHM        = 10.0;   // MQ module load resistor
const float R0_MQ4 = 10.0, R0_MQ7 = 10.0, R0_H2S = 10.0;  // CALIBRATE: sensor resistance in clean air (kOhm)
const float O2_AIR_COUNTS      = 600.0;  // CALIBRATE: ADC reading in fresh air (=20.9 % O2) — auto re-measured at boot
const float VBAT_DIV           = 3.0;    // divider ratio (R1+R2)/R2
const float VBAT_EMPTY = 6.0, VBAT_FULL = 8.4; // 2S Li-ion
const uint16_t REPORT_MS = 500;
const uint16_t MQ_WARMUP_S = 60;         // keep the probe at the portal while the heaters warm up

// QMC5883L (very common "HMC5883L" breakout) — I2C 0x0D.  If you have a real HMC5883L change the address/registers.
const uint8_t MAG_ADDR = 0x0D;
const float MAG_DECLINATION_DEG = -0.5;  // CALIBRATE: magnetic declination at your location (Imphal ~ -0.5 deg)
int16_t magMinX = -1000, magMaxX = 1000, magMinY = -1000, magMaxY = 1000; // CALIBRATE: rotate the probe 360 deg and note extremes
// MPU6050 (pitch) — I2C 0x68, only accelerometer used
const uint8_t IMU_ADDR = 0x68;

DHT dht(PIN_DHT, DHT22);
SoftwareSerial bt(BT_RX, BT_TX);

volatile uint32_t encPulses = 0;
void onEnc() { encPulses++; }

float o2AirCounts = O2_AIR_COUNTS;
uint32_t lastReport = 0;
String tag = "";
bool haveMag = false, haveImu = false;

// ---------------- helpers ----------------
float mqRatio(uint8_t pin, float r0) {
  float v = analogRead(pin) * (5.0 / 1023.0);
  if (v < 0.01) v = 0.01;
  float rs = (5.0 - v) / v * R_LOAD_KOHM;
  return rs / r0;
}
// ppm = a * ratio^b  (curve-fit constants from typical datasheet curves — CALIBRATE against a reference)
float ppmFromRatio(float ratio, float a, float b) { return a * pow(ratio, b); }

float readHeading() {
  if (!haveMag) return -1;
  Wire.beginTransmission(MAG_ADDR); Wire.write(0x00); if (Wire.endTransmission() != 0) return -1;
  Wire.requestFrom(MAG_ADDR, (uint8_t)6);
  if (Wire.available() < 6) return -1;
  int16_t x = Wire.read() | (Wire.read() << 8);
  int16_t y = Wire.read() | (Wire.read() << 8);
  Wire.read(); Wire.read(); // z ignored
  float cx = x - (magMaxX + magMinX) / 2.0, cy = y - (magMaxY + magMinY) / 2.0; // hard-iron offset
  float h = atan2((float)cy, (float)cx) * 180.0 / PI + MAG_DECLINATION_DEG;     // adjust sign/axes to your mounting
  while (h < 0) h += 360; while (h >= 360) h -= 360;
  return h;
}

float readPitch() { // degrees, + = nose up (adjust axes to your mounting)
  if (!haveImu) return 0;
  Wire.beginTransmission(IMU_ADDR); Wire.write(0x3B); if (Wire.endTransmission(false) != 0) return 0;
  Wire.requestFrom(IMU_ADDR, (uint8_t)6);
  if (Wire.available() < 6) return 0;
  int16_t ax = (Wire.read() << 8) | Wire.read();
  int16_t ay = (Wire.read() << 8) | Wire.read();
  int16_t az = (Wire.read() << 8) | Wire.read();
  return atan2((float)ax, sqrt((float)ay * ay + (float)az * az)) * 180.0 / PI;
}

float readBatteryPct() {
  float v = analogRead(PIN_VBAT) * (5.0 / 1023.0) * VBAT_DIV;
  float p = (v - VBAT_EMPTY) / (VBAT_FULL - VBAT_EMPTY) * 100.0;
  return constrain(p, 0, 100);
}

// motor control
uint8_t speedPwm = 160;
void drive(int l, int r) { // -255..255
  digitalWrite(IN1, l > 0); digitalWrite(IN2, l < 0); analogWrite(ENA, abs(l));
  digitalWrite(IN3, r > 0); digitalWrite(IN4, r < 0); analogWrite(ENB, abs(r));
}

void handleCommand(String c, Stream &out) {
  c.trim(); c.toUpperCase();
  if (c == "FWD") drive(speedPwm, speedPwm);
  else if (c == "REV") drive(-speedPwm, -speedPwm);
  else if (c == "LEFT") drive(-speedPwm, speedPwm);
  else if (c == "RIGHT") drive(speedPwm, -speedPwm);
  else if (c == "STOP") drive(0, 0);
  else if (c.startsWith("SPEED")) speedPwm = constrain(c.substring(5).toInt(), 0, 255);
  else if (c.startsWith("LIGHT")) digitalWrite(PIN_LIGHT, c.endsWith("1"));
  else if (c.startsWith("TAG")) { tag = c.substring(3); tag.trim(); }
  else if (c == "PING") { out.println(F("{\"pong\":1}")); return; }
  else return;
  out.print(F("# ok ")); out.println(c);   // lines that are not JSON are shown in grey on the site
}

void printKV(Stream &s, const __FlashStringHelper *k, float v, uint8_t dec, bool first = false) {
  if (!first) s.print(','); s.print('"'); s.print(k); s.print(F("\":")); s.print(v, dec);
}

void report(Stream &s) {
  float dist = encPulses / ENC_PULSES_PER_REV * WHEEL_CIRC_M;
  float rCH4 = mqRatio(PIN_MQ4, R0_MQ4), rCO = mqRatio(PIN_MQ7, R0_MQ7), rH2S = mqRatio(PIN_H2S, R0_H2S);
  float ch4 = ppmFromRatio(rCH4, 1012.7, -2.786) / 10000.0;   // % vol  (MQ-4 typical curve)  CALIBRATE
  float co  = ppmFromRatio(rCO, 99.042, -1.518);              // ppm    (MQ-7 typical curve)  CALIBRATE
  float h2s = ppmFromRatio(rH2S, 40.0, -2.0) ;                // ppm    PLACEHOLDER curve — CALIBRATE
  float o2  = 20.9 * analogRead(PIN_O2) / o2AirCounts;
  float t = dht.readTemperature(), h = dht.readHumidity();
  float hdg = readHeading();

  s.print('{');
  printKV(s, F("d"), dist, 2, true);
  if (hdg >= 0) printKV(s, F("h"), hdg, 1);
  printKV(s, F("p"), readPitch(), 1);
  printKV(s, F("ch4"), ch4, 2);
  printKV(s, F("co"), co, 1);
  printKV(s, F("o2"), o2, 1);
  printKV(s, F("h2s"), h2s, 1);
  if (!isnan(t)) printKV(s, F("tmp"), t, 1);
  if (!isnan(h)) printKV(s, F("hum"), h, 0);
  printKV(s, F("bat"), readBatteryPct(), 0);
  if (tag.length()) { s.print(F(",\"n\":\"")); s.print(tag); s.print('"'); tag = ""; }   // beacon tag consumed once
  s.println('}');
}

void setup() {
  Serial.begin(115200);
  bt.begin(9600);
  pinMode(PIN_ENC, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(PIN_ENC), onEnc, FALLING);
  pinMode(PIN_LIGHT, OUTPUT);
  pinMode(ENA, OUTPUT); pinMode(IN1, OUTPUT); pinMode(IN2, OUTPUT); pinMode(ENB, OUTPUT); pinMode(IN3, OUTPUT); pinMode(IN4, OUTPUT);
  drive(0, 0);
  dht.begin();
  Wire.begin();
  // detect magnetometer + IMU
  Wire.beginTransmission(MAG_ADDR); haveMag = (Wire.endTransmission() == 0);
  if (haveMag) { Wire.beginTransmission(MAG_ADDR); Wire.write(0x0B); Wire.write(0x01); Wire.endTransmission();
                 Wire.beginTransmission(MAG_ADDR); Wire.write(0x09); Wire.write(0x1D); Wire.endTransmission(); } // continuous, 200 Hz, 8G, OSR512
  Wire.beginTransmission(IMU_ADDR); haveImu = (Wire.endTransmission() == 0);
  if (haveImu) { Wire.beginTransmission(IMU_ADDR); Wire.write(0x6B); Wire.write(0); Wire.endTransmission(); } // wake MPU6050
  // one-point O2 calibration in fresh air at boot
  uint32_t sum = 0; for (int i = 0; i < 32; i++) { sum += analogRead(PIN_O2); delay(10); }
  if (sum / 32 > 50) o2AirCounts = sum / 32.0;
  Serial.println(F("# Re-spect probe ready — keep at the portal while MQ sensors warm up"));
}

String lineUsb = "", lineBt = "";
void loop() {
  while (Serial.available()) { char c = Serial.read(); if (c == '\n') { handleCommand(lineUsb, Serial); lineUsb = ""; } else if (lineUsb.length() < 40) lineUsb += c; }
  while (bt.available())     { char c = bt.read();     if (c == '\n') { handleCommand(lineBt, bt);     lineBt = ""; }  else if (lineBt.length() < 40) lineBt += c; }

  if (millis() - lastReport >= REPORT_MS) {
    lastReport = millis();
    report(Serial);
    report(bt);   // comment out if no Bluetooth module is fitted
  }
}
