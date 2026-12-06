// Oppdiktede, men realistiske data: 35 dager med målinger hvert 15. minutt.
// Samme form som Firestore-dataene får senere, så skjermene ikke merker forskjell.

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const STEP = 15 * MIN;

// Liten deterministisk tilfeldighetsgenerator, så demoen ser lik ut hver gang
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const PROFILES = [
  // dry = vekt tørr (potte+bark+plante), span = vann den tar opp, rate = gram/dag
  { id: "rosa", name: "Rosa", color: "pink", dry: 1552, span: 128, rate: 12.5, cycle: 10, lastWaterDaysAgo: 1.8 },
  { id: "snohvit", name: "Snøhvit", color: "white", dry: 1498, span: 118, rate: 11, cycle: 11, lastWaterDaysAgo: 6.9, awayMinAgo: 38 },
  { id: "lise", name: "Lilla Lise", color: "purple", dry: 1476, span: 122, rate: 12, cycle: 11, lastWaterDaysAgo: 10.5 },
  { id: "gullet", name: "Gullet", color: "yellow", dry: 1611, span: 135, rate: 13, cycle: 10, lastWaterDaysAgo: 8.5 },
];

function plantReadings(p, now, rand) {
  const start = now - 35 * DAY;
  const lastWater = now - p.lastWaterDaysAgo * DAY;
  const waterings = [3, 2, 1].map((k) => lastWater - k * p.cycle * DAY).concat(lastWater);
  const awayStart = p.awayMinAgo != null ? now - p.awayMinAgo * MIN : null;
  const out = [];
  let volts = 3.08 - rand() * 0.04;

  for (let t = start; t <= now; t += STEP) {
    // Hvilken vanning er vi etter?
    const wi = waterings.filter((w) => w <= t).length - 1;
    const wt = wi >= 0 ? waterings[wi] : start - 3 * DAY;
    const days = (t - wt) / DAY;
    // Planten drikker mest på dagtid
    const hour = new Date(t).getHours();
    const dayFactor = hour >= 9 && hour <= 16 ? 1.35 : 0.8;
    let water = p.span - p.rate * days * (0.95 + 0.05 * dayFactor);
    water = Math.max(-8, water);
    // Like etter vanning: litt ekstra vann som renner av de første timene
    if (days < 0.15) water += 14 * (1 - days / 0.15);

    let g = p.dry + water + (rand() - 0.5) * 2.4;
    // Potta er borte mens hun vanner (ca. 40 min før hver vanning), og nå for Snøhvit
    const awayBeforeWater = waterings.some((w) => t < w && w - t <= 40 * MIN);
    if (awayBeforeWater || (awayStart && t >= awayStart)) g = (rand() - 0.5) * 3;

    volts -= 0.0000025 * (1 + rand());
    out.push({ t, g: Math.round(g * 10) / 10, v: Math.round(volts * 1000) / 1000 });
  }
  return out;
}

function windowAt(t, rand) {
  const d = new Date(t);
  const h = d.getHours() + d.getMinutes() / 60;
  // Desember i Norge: lyst ca. 9:30–15:00. Litt sol noen dager.
  const sunny = (Math.floor(t / DAY) % 3) === 0;
  const daylight = h > 9.3 && h < 15.2 ? Math.sin(((h - 9.3) / 5.9) * Math.PI) : 0;
  const lux = Math.max(0, daylight * (sunny ? 9000 : 2600) + (rand() - 0.5) * 120 + 15);
  const tempC = 20.6 + daylight * (sunny ? 2.4 : 0.8) + (rand() - 0.5) * 0.3;
  const rh = 31 + (1 - daylight) * 4 + (rand() - 0.5) * 1.5;
  return { t, lux: Math.round(lux), tempC: Math.round(tempC * 10) / 10, rh: Math.round(rh) };
}

export function makeDemo(now = Date.now()) {
  now = Math.floor(now / STEP) * STEP;
  const rand = rng(20261224);
  const plants = PROFILES.map(({ id, name, color }, i) => ({ id, name, color, puck: `puck-${i + 1}` }));
  const readings = Object.fromEntries(PROFILES.map((p) => [p.id, plantReadings(p, now, rand)]));
  const windowHistory = [];
  for (let t = now - 2 * DAY; t <= now; t += STEP) windowHistory.push(windowAt(t, rand));
  return { plants, readings, window: windowHistory[windowHistory.length - 1], windowHistory, now };
}
