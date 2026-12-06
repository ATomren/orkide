// Humør-motoren: gjør rå vekt-målinger om til "glad", "tørst", "på vanningstur" osv.
// Stasjonen sender bare tall; all tolkning skjer her, så den kan justeres uten å røre maskinvaren.

const HOUR = 3600e3;
const DAY = 24 * HOUR;

export const TUNING = {
  awayBelowGrams: 300,      // vekt under dette = potta er løftet av pucken
  wateringJumpGrams: 40,    // økning større enn dette mellom to målinger = vanning
  offlineAfterMs: 2 * HOUR, // ingen måling på så lenge = ingen kontakt
  thirstyLevel: 0.12,       // under 12 % vann igjen = tørst
  soonDays: 3,              // tørst innen så mange dager = "tørst snart"
  defaultSpanGrams: 120,    // antatt forskjell tørr/våt før appen har lært
  lowBatteryVolts: 2.65,
};

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const clamp01 = (x) => Math.max(0, Math.min(1, x));

/** Finn vanninger: hopp opp i vekt, også over en periode der potta var borte. */
export function findWaterings(readings, t = TUNING) {
  const present = readings.filter((r) => r.g >= t.awayBelowGrams);
  const events = [];
  for (let i = 1; i < present.length; i++) {
    const before = present[i - 1];
    const after = present[i];
    if (after.g - before.g >= t.wateringJumpGrams) {
      // Toppvekt de neste 3 timene (vann renner av / setter seg)
      const peak = present
        .slice(i, i + 13)
        .filter((r) => r.t - after.t <= 3 * HOUR)
        .reduce((m, r) => Math.max(m, r.g), after.g);
      events.push({ t: after.t, before: before.g, after: peak });
    }
  }
  return events;
}

/** Lineær trend (gram per dag) for målinger siden siste vanning, uten de første 3 timene. */
function dailySlope(points) {
  if (points.length < 8) return null;
  const t0 = points[0].t;
  const xs = points.map((p) => (p.t - t0) / DAY);
  const ys = points.map((p) => p.g);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return den ? num / den : null;
}

/**
 * Analyser én plante.
 * readings: [{ t: ms, g: gram, v?: volt }] sortert på tid.
 */
export function analyzePlant(readings, now = Date.now(), t = TUNING) {
  const last = readings[readings.length - 1];
  if (!last) return { status: "nodata", label: "Venter på første måling", tone: "quiet" };

  const waterings = findWaterings(readings, t);
  const dry = median(waterings.slice(-3).map((w) => w.before));
  const wet = median(waterings.slice(-3).map((w) => w.after));

  const present = readings.filter((r) => r.g >= t.awayBelowGrams);
  const lastPresent = present[present.length - 1];
  const lastWatering = waterings[waterings.length - 1] || null;

  // Referanser: lært fra vanninger, ellers et fornuftig anslag
  const wetRef = wet ?? (lastPresent ? Math.max(...present.slice(-96 * 7).map((r) => r.g)) : null);
  const dryRef = dry ?? (wetRef != null ? wetRef - t.defaultSpanGrams : null);
  const learned = waterings.length > 0;

  const level = lastPresent && wetRef != null && wetRef > dryRef
    ? clamp01((lastPresent.g - dryRef) / (wetRef - dryRef))
    : null;

  const since = lastWatering ? lastWatering.t + 3 * HOUR : (present[0]?.t ?? now);
  const slope = dailySlope(present.filter((r) => r.t >= since));
  const daysLeft = slope && slope < -1 && lastPresent
    ? Math.max(0, (lastPresent.g - dryRef) / -slope)
    : null;

  const battery = last.v ?? null;
  const base = {
    weight: lastPresent?.g ?? null,
    level, daysLeft, dry: dryRef, wet: wetRef, learned,
    waterings, lastWatered: lastWatering?.t ?? null,
    battery, lowBattery: battery != null && battery < t.lowBatteryVolts,
    lastSeen: last.t,
  };

  if (now - last.t > t.offlineAfterMs) {
    return { ...base, status: "offline", label: "Ingen kontakt", tone: "quiet",
      detail: `Sist hørt ${relTime(last.t, now)}` };
  }
  if (last.g < t.awayBelowGrams) {
    const awayFrom = [...readings].reverse().find((r) => r.g >= t.awayBelowGrams);
    const awaySince = awayFrom ? readings[readings.indexOf(awayFrom) + 1]?.t ?? last.t : last.t;
    return { ...base, status: "away", label: "På vanningstur", tone: "away", awaySince,
      detail: `Borte siden ${clock(awaySince)}` };
  }
  if (level != null && level <= t.thirstyLevel) {
    return { ...base, status: "thirsty", label: "Tørst", tone: "thirsty",
      detail: lastWatering ? `Sist vannet ${relDays(lastWatering.t, now)}` : "Trenger vann" };
  }
  if (daysLeft != null && daysLeft <= t.soonDays) {
    const d = Math.max(1, Math.round(daysLeft));
    return { ...base, status: "soon", label: d <= 1 ? "Tørst i morgen" : `Tørst om ${d} dager`, tone: "soon",
      detail: lastWatering ? `Sist vannet ${relDays(lastWatering.t, now)}` : "" };
  }
  return { ...base, status: "happy", label: "Glad", tone: "happy",
    detail: daysLeft != null
      ? `Tørst om ca. ${Math.round(daysLeft)} dager`
      : lastWatering ? `Sist vannet ${relDays(lastWatering.t, now)}` : "Lærer seg planten" };
}

/** Forholdene i vinduet (felles for alle plantene). */
export function analyzeWindow(w) {
  if (!w) return [];
  const notes = [];
  if (w.lux != null) {
    notes.push(w.lux > 30000 ? { icon: "sun", text: "Litt mye sol nå", tone: "soon" }
      : w.lux > 2000 ? { icon: "sun", text: "Godt med lys" , tone: "happy" }
      : w.lux > 200 ? { icon: "sun", text: "Litt lite lys", tone: "quiet" }
      : { icon: "moon", text: "Mørkt ute", tone: "quiet" });
  }
  if (w.tempC != null) {
    const tC = Math.round(w.tempC);
    notes.push(w.tempC < 16 ? { icon: "temp", text: `${tC} °C – litt kaldt`, tone: "soon" }
      : w.tempC > 30 ? { icon: "temp", text: `${tC} °C – litt varmt`, tone: "soon" }
      : { icon: "temp", text: `${tC} °C i vinduet`, tone: "happy" });
  }
  if (w.rh != null) {
    const rh = Math.round(w.rh);
    notes.push(w.rh < 35 ? { icon: "drop", text: `Luften er tørr (${rh} %)`, tone: "soon" }
      : { icon: "drop", text: `Luftfuktighet ${rh} %`, tone: "happy" });
  }
  return notes;
}

export function clock(ms) {
  return new Date(ms).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" });
}

export function relDays(ms, now = Date.now()) {
  const startOf = (x) => { const d = new Date(x); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const days = Math.round((startOf(now) - startOf(ms)) / DAY);
  if (days <= 0) return "i dag";
  if (days === 1) return "i går";
  if (days < 7) return new Date(ms).toLocaleDateString("nb-NO", { weekday: "long" });
  return `for ${days} dager siden`;
}

export function relTime(ms, now = Date.now()) {
  const min = Math.round((now - ms) / 60e3);
  if (min < 60) return `for ${min} min siden`;
  const h = Math.round(min / 60);
  if (h < 24) return `for ${h} t siden`;
  return relDays(ms, now);
}
