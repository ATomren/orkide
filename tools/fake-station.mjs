#!/usr/bin/env node
// Test-stasjon: later som den ekte stasjonen og sender målinger til Firestore,
// så appen kan testes før maskinvaren finnes. Skriver i nøyaktig samme format som stasjonen skal.
//
//   node tools/fake-station.mjs historikk      5 dager med målinger (med én vanning) – kjør denne først
//   node tools/fake-station.mjs maaling        én ny måling (potta er litt lettere)
//   node tools/fake-station.mjs vann           potta kommer tilbake nyvannet (+120 g)
//   node tools/fake-station.mjs borte          potta er løftet av pucken
//   node tools/fake-station.mjs kjor [sek]     ny måling hvert N. sekund (standard 60) til Ctrl+C
//
//   --puck=navn   hvilken puck det gjelder (standard: puck-test)
//
// Passordet til stasjons-brukeren hentes fra Macens nøkkelring (aldri fra en fil).
// Legg det inn én gang (du blir spurt om passordet, og det vises ikke):
//   security add-generic-password -a stasjon@orkide.invalid -s orkide-station -w

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as cloud from "../cloud.js";

const here = dirname(fileURLToPath(import.meta.url));
const STATION_EMAIL = "stasjon@orkide.invalid";
const KEYCHAIN_SERVICE = "orkide-station";
const STATE_FILE = join(here, "fake-state.local.json");
const MIN = 60e3, DAY = 24 * 60 * MIN;

const args = process.argv.slice(2);
const cmd = args.find((a) => !a.startsWith("--")) || "hjelp";
const puck = (args.find((a) => a.startsWith("--puck=")) || "--puck=puck-test").slice(7);

// API-nøkkelen er begrenset til appens adresse, så skriptet sier at det kommer derfra.
cloud.setExtraHeaders({ Referer: "https://atomren.github.io/orkide/" });

const loadState = () => (existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : {});
const saveState = (s) => writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
const noise = (a) => (Math.random() - 0.5) * a;
const round1 = (x) => Math.round(x * 10) / 10;

function windowNow(t = Date.now()) {
  const d = new Date(t), h = d.getHours() + d.getMinutes() / 60;
  const daylight = h > 9.3 && h < 15.2 ? Math.sin(((h - 9.3) / 5.9) * Math.PI) : 0;
  return { t, lux: Math.round(daylight * 4000 + 12 + noise(20)), tempC: round1(20.8 + daylight + noise(0.4)), rh: Math.round(33 + noise(3)) };
}

async function login() {
  let password;
  try {
    password = execFileSync("security", ["find-generic-password", "-a", STATION_EMAIL, "-s", KEYCHAIN_SERVICE, "-w"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    console.error("Fant ikke stasjonens passord i nøkkelringen. Legg det inn én gang med:\n" +
      `  security add-generic-password -a ${STATION_EMAIL} -s ${KEYCHAIN_SERVICE} -w`);
    process.exit(1);
  }
  const user = await cloud.signIn(STATION_EMAIL, password);
  password = null;
  console.log(`Logget inn som stasjonen (${user.email})`);
}

async function send(points) {
  const writes = cloud.readingWrites(puck, points);
  writes.push({ update: { name: cloud.docName("window/latest"), fields: cloud.encodeFields(windowNow()) } });
  await cloud.commit(writes);
  const last = points[points.length - 1];
  console.log(`Sendt ${points.length} måling(er) for ${puck}. Siste: ${last.g} g kl. ${new Date(last.t).toLocaleTimeString("nb-NO")}`);
}

function history() {
  // 5 dager: tørker 18 g/døgn, vannet for 3,2 dager siden (borte 40 min før)
  const now = Date.now(), dry = 1552, span = 125, rate = 18;
  const watered = [now - 10 * DAY, now - 3.2 * DAY];
  const pts = [];
  for (let t = now - 5 * DAY; t <= now; t += 15 * MIN) {
    const last = watered.filter((w) => w <= t).pop();
    const days = (t - last) / DAY;
    let g = dry + Math.max(-6, span - rate * days) + (days < 0.15 ? 12 * (1 - days / 0.15) : 0) + noise(2);
    if (watered.some((w) => t < w && w - t <= 40 * MIN)) g = noise(3);
    pts.push({ t, g: round1(g), v: round1(3.05 - (now - t) / DAY * 0.0002) });
  }
  return pts;
}

async function main() {
  const state = loadState();
  const v = 3.04;
  switch (cmd) {
    case "historikk": {
      await login();
      const pts = history();
      await send(pts);
      saveState({ g: pts[pts.length - 1].g });
      break;
    }
    case "maaling": {
      await login();
      const g = round1((state.g ?? 1640) - 0.4 + noise(1.5));
      await send([{ t: Date.now(), g, v }]);
      saveState({ g });
      break;
    }
    case "vann": {
      await login();
      const g = round1((state.g ?? 1560) + 120 + noise(4));
      await send([{ t: Date.now(), g, v }]);
      saveState({ g });
      break;
    }
    case "borte": {
      await login();
      await send([{ t: Date.now(), g: round1(noise(3)), v }]); // husker vekten til potta kommer tilbake
      break;
    }
    case "kjor": {
      const sec = Number(args.find((a) => /^\d+$/.test(a)) || 60);
      await login();
      let g = state.g ?? 1640;
      console.log(`Sender en måling hvert ${sec}. sekund. Ctrl+C for å stoppe.`);
      for (;;) {
        g = round1(g - 0.3 + noise(1.2));
        await send([{ t: Date.now(), g, v }]);
        saveState({ g });
        await new Promise((r) => setTimeout(r, sec * 1000));
      }
    }
    default:
      console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 18).join("\n").replace(/^\/\/ ?/gm, ""));
  }
}

main().catch((e) => { console.error(`Feil: ${e.message}`); process.exit(1); });
