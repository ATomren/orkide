import { firebaseConfig } from "./firebase-config.js";
import { analyzePlant, analyzeWindow, relDays, clock } from "./engine.js";
import { makeDemo } from "./demo.js";

const DAY = 24 * 3600e3;
const params = new URLSearchParams(location.search);
const demo = params.has("demo");
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- Plantenavn og farger (lagres lokalt i demoen; i Firestore senere) ----------
const PETALS = {
  pink:   { label: "Rosa",  fill: "#f6d6e3", edge: "#c4607f" },
  white:  { label: "Hvit",  fill: "#fbf8f4", edge: "#b9b3a8" },
  purple: { label: "Lilla", fill: "#e3d7f3", edge: "#7d5bb0" },
  yellow: { label: "Gul",   fill: "#f8e7b8", edge: "#b88a1c" },
  coral:  { label: "Korall",fill: "#f9d5c7", edge: "#c8603a" },
};
const SETTINGS_KEY = demo ? "orkide.demo.plants" : "orkide.plants";
const loadOverrides = () => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; } };
const saveOverrides = (o) => localStorage.setItem(SETTINGS_KEY, JSON.stringify(o));

// ---------- Lys / mørk modus ----------
// "auto" følger iPadens innstilling; "light"/"dark" overstyrer.
const THEME_KEY = "orkide.theme";
const getTheme = () => localStorage.getItem(THEME_KEY) || "auto";
const effectiveDark = () => getTheme() === "dark" ||
  (getTheme() === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);

function applyTheme() {
  const t = getTheme();
  if (t === "auto") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", t);
  const bg = effectiveDark() ? "#1c1b19" : "#f6f3ee";
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", bg));
}
function setTheme(t) { localStorage.setItem(THEME_KEY, t); applyTheme(); render(); }
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { applyTheme(); render(); });

// ---------- Data ----------
function loadData() {
  if (demo) return makeDemo();
  return null; // Kobles til Firestore når stasjonen finnes (steg 4)
}

function withOverrides(plants) {
  const o = loadOverrides();
  return plants.map((p) => ({ ...p, ...(o[p.id] || {}) }));
}

// ---------- Små byggeklosser ----------
// Om natten (22–07) sover de glade blomstene
const isNight = (d = new Date()) => d.getHours() >= 22 || d.getHours() < 7;
let flowerSeq = 0;

function flower(color, tone, size = 72, { animate = true } = {}) {
  const p = PETALS[color] || PETALS.pink;
  const sleeping = isNight() && (tone === "happy" || tone === "soon");
  const droop = tone === "thirsty" ? 'transform="rotate(8 32 34)"' : "";
  const faded = tone === "thirsty" ? 'opacity="0.75"' : "";
  const closed = tone === "away" || sleeping;
  const eyes = closed
    ? '<path d="M27 31 q2 2 4 0 M33 31 q2 2 4 0" fill="none" stroke="#3a2a2f" stroke-width="1.3" stroke-linecap="round"/>'
    : '<g class="eyes"><circle cx="29" cy="31" r="1.4" fill="#3a2a2f"/><circle cx="35" cy="31" r="1.4" fill="#3a2a2f"/></g>';
  // Hver blomst får sin egen takt, så de ikke svaier og blunker i kor
  const n = flowerSeq++;
  const style = `--sway-delay:${-((n * 2.3) % 7).toFixed(1)}s;--blink-delay:${(1.5 + (n * 3.7) % 9).toFixed(1)}s`;
  const motion = !animate ? "" : tone === "away" ? "" : tone === "thirsty" ? "droopy" : sleeping ? "sleepy" : "swaying";
  const mouth = {
    happy:   '<path d="M28.5 35 q3.5 3.5 7 0" fill="none" stroke="#3a2a2f" stroke-width="1.3" stroke-linecap="round"/>',
    soon:    '<path d="M29 36 q3 1.5 6 0" fill="none" stroke="#3a2a2f" stroke-width="1.3" stroke-linecap="round"/>',
    thirsty: '<path d="M28.5 37 q3.5 -3 7 0" fill="none" stroke="#3a2a2f" stroke-width="1.3" stroke-linecap="round"/>',
    away:    '<circle cx="32" cy="36" r="1.2" fill="#3a2a2f"/>',
    quiet:   '<path d="M29.5 36 h5" stroke="#3a2a2f" stroke-width="1.3" stroke-linecap="round"/>',
  }[tone] || "";
  const extra = tone === "away"
    ? '<path d="M50 10 q4 6 0 9 q-4 -3 0 -9z" fill="#7fb3e6" stroke="#3d7cc2" stroke-width="0.8"/>'
    : sleeping ? '<g class="zzz"><text x="45" y="17" font-size="8" fill="#8a857c" font-family="system-ui">z</text><text x="50" y="11" font-size="6" fill="#8a857c" font-family="system-ui">z</text></g>'
    : tone === "quiet" ? '<text x="47" y="16" font-size="9" fill="#8a857c" font-family="system-ui">?</text>' : "";
  return `<svg class="flower ${motion}" style="${style}" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">
    <g ${droop} ${faded} fill="${p.fill}" stroke="${p.edge}" stroke-width="1.2">
      <ellipse cx="32" cy="15" rx="9" ry="12"/>
      <ellipse cx="17" cy="29" rx="13" ry="8.5"/>
      <ellipse cx="47" cy="29" rx="13" ry="8.5"/>
      <ellipse cx="24" cy="46" rx="8.5" ry="11"/>
      <ellipse cx="40" cy="46" rx="8.5" ry="11"/>
      <circle cx="32" cy="33" r="10" fill="#f7e3a8" stroke="#d4a93f"/>
    </g>${eyes}${mouth}${extra}</svg>`;
}

const ICONS = {
  sun: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  moon: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  temp: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M10 4a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="17" r="1.6" fill="currentColor"/></svg>',
  drop: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  sliders: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="16" cy="6" r="2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="10" cy="12" r="2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="18" cy="18" r="2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  battery: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="3" y="7" width="16" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M21 10.5v3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><rect x="5.5" y="9.5" width="3" height="5" fill="currentColor"/></svg>',
};

function waterBar(level) {
  if (level == null) return "";
  const pct = Math.round(level * 100);
  return `<div class="bar" role="img" aria-label="Omtrent ${pct} prosent vann igjen"><div style="width:${Math.max(3, pct)}%"></div></div>`;
}

// ---------- Skjerm: oversikt ----------
function renderOverview(data) {
  const plants = withOverrides(data.plants);
  const results = plants.map((p) => ({ p, a: analyzePlant(data.readings[p.id] || [], data.now) }));
  const fine = results.filter((r) => r.a.status === "happy" || r.a.status === "away").length;

  const summary = results.length
    ? `<p class="summary">${fine === results.length ? "Alle orkideene har det fint" : `${fine} av ${results.length} har det fint`}</p>`
    : "";

  const cards = results.map(({ p, a }) => `
    <a class="card tone-${a.tone}" href="#plante/${encodeURIComponent(p.id)}">
      ${flower(p.color, a.tone)}
      <div class="card__name">${esc(p.name)}</div>
      <span class="pill">${esc(a.label)}</span>
      <div class="card__detail">${esc(a.detail || "")}</div>
      ${a.status === "away" ? "" : waterBar(a.level)}
      ${a.lowBattery ? `<div class="card__battery">${ICONS.battery} Bytt batteri snart</div>` : ""}
    </a>`).join("");

  const notes = analyzeWindow(data.window).map((n) =>
    `<div class="note tone-${n.tone}">${ICONS[n.icon] || ""}<span>${esc(n.text)}</span></div>`).join("");

  $("#view").innerHTML = `
    ${summary}
    <section class="grid">${cards}</section>
    <h2 class="section-title">I vinduet</h2>
    <section class="notes">${notes}</section>`;
}

// ---------- Skjerm: plantedetalj ----------
function weightChart(readings, a, now) {
  const W = 680, H = 220, L = 8, R = 8, T = 26, B = 28;
  const from = now - 14 * DAY;
  const pts = readings.filter((r) => r.t >= from);
  const present = pts.filter((r) => r.g >= 300);
  if (present.length < 2) return "";
  const lo = Math.min(a.dry ?? Infinity, ...present.map((r) => r.g)) - 20;
  const hi = Math.max(a.wet ?? -Infinity, ...present.map((r) => r.g)) + 20;
  const x = (t) => L + ((t - from) / (now - from)) * (W - L - R);
  const y = (g) => T + (1 - (g - lo) / (hi - lo)) * (H - T - B);

  // Bryt linjen der potta var borte
  let d = "", pen = false;
  for (const r of pts) {
    if (r.g < 300) { pen = false; continue; }
    d += `${pen ? "L" : "M"}${x(r.t).toFixed(1)} ${y(r.g).toFixed(1)} `;
    pen = true;
  }
  const guide = (g, label) => g == null ? "" :
    `<line x1="${L}" x2="${W - R}" y1="${y(g)}" y2="${y(g)}" class="guide"/>
     <text x="${W - R}" y="${y(g) - 5}" text-anchor="end" class="chart-label">${label}</text>`;
  const drops = a.waterings.filter((w) => w.t >= from).map((w) =>
    `<g class="drop-mark"><line x1="${x(w.t)}" x2="${x(w.t)}" y1="${T - 6}" y2="${H - B}"/>
     <path d="M${x(w.t)} ${T - 22} q5 7 0 10 q-5 -3 0 -10z"/></g>`).join("");
  const ticks = [];
  for (let k = 0; k <= 14; k += 2) {
    const t = now - (14 - k) * DAY;
    const lbl = k === 14 ? "i dag" : new Date(t).toLocaleDateString("nb-NO", { weekday: "short" }).replace(".", "");
    ticks.push(`<text x="${x(t)}" y="${H - 8}" text-anchor="${k === 0 ? "start" : k === 14 ? "end" : "middle"}" class="chart-label">${lbl}</text>`);
  }
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Vekten de siste 14 dagene, med vanninger markert">
    ${guide(a.wet, "nyvannet")}${guide(a.dry, "tørr")}${drops}
    <path d="${d}" class="line"/>${ticks.join("")}</svg>`;
}

function renderDetail(data, id) {
  const p = withOverrides(data.plants).find((x) => x.id === id);
  if (!p) { location.hash = ""; return; }
  const readings = data.readings[p.id] || [];
  const a = analyzePlant(readings, data.now);
  const facts = [
    ["Sist vannet", a.lastWatered ? `${relDays(a.lastWatered, data.now)}, kl. ${clock(a.lastWatered)}` : "Ikke registrert ennå"],
    ["Vann igjen", a.level != null && a.status !== "away" ? `ca. ${Math.round(a.level * 100)} %` : "–"],
    ["Vekt nå", a.weight != null && a.status !== "away" ? `${Math.round(a.weight)} g` : "Potta er ikke på pucken"],
    ["Batteri", a.battery != null ? (a.lowBattery ? "Bytt snart" : "Bra") : "–"],
  ];
  $("#view").innerHTML = `
    <a class="back" href="#">${ICONS.back} Alle orkideene</a>
    <section class="detail tone-${a.tone}">
      ${flower(p.color, a.tone, 120)}
      <div>
        <h2 class="detail__name">${esc(p.name)}</h2>
        <span class="pill">${esc(a.label)}</span>
        <p class="detail__text">${esc(a.detail || "")}</p>
      </div>
    </section>
    <h2 class="section-title">Siste to uker</h2>
    <div class="chart-wrap">${weightChart(readings, a, data.now)}
      <p class="chart-help">Vekten går sakte ned når barken tørker, og hopper opp når hun vanner.</p></div>
    <dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
    ${a.learned ? "" : '<p class="hint">Appen lærer hva «tørr» og «nyvannet» er for denne planten etter første vanning.</p>'}`;
}

// ---------- Skjerm: innstillinger ----------
function renderSettings(data) {
  const plants = withOverrides(data.plants);
  const rows = plants.map((p) => `
    <div class="setting" data-id="${esc(p.id)}">
      ${flower(p.color, "happy", 48, { animate: false })}
      <label class="setting__field">Navn
        <input type="text" value="${esc(p.name)}" maxlength="24" data-k="name" autocomplete="off">
      </label>
      <label class="setting__field">Farge
        <select data-k="color">${Object.entries(PETALS).map(([k, v]) =>
          `<option value="${k}" ${k === p.color ? "selected" : ""}>${v.label}</option>`).join("")}</select>
      </label>
      <span class="setting__puck">${esc(p.puck || "")}</span>
    </div>`).join("");
  const theme = getTheme();
  const themeOpt = (v, label, icon) => `
    <label class="seg__opt"><input type="radio" name="theme" value="${v}" ${theme === v ? "checked" : ""}>
      <span>${icon}${label}</span></label>`;
  $("#view").innerHTML = `
    <a class="back" href="#">${ICONS.back} Ferdig</a>
    <h2 class="section-title">Utseende</h2>
    <div class="seg" role="radiogroup" aria-label="Utseende">
      ${themeOpt("auto", "Automatisk", "")}${themeOpt("light", "Dag", ICONS.sun)}${themeOpt("dark", "Natt", ICONS.moon)}
    </div>
    <p class="hint">Automatisk følger iPaden: lyst om dagen og mørkt om kvelden hvis iPaden er stilt slik.</p>
    <h2 class="section-title">Plantene</h2>
    <section class="settings">${rows}</section>
    <p class="hint">Endringer lagres med en gang.${demo ? " I demoen lagres de bare på denne enheten." : ""}</p>`;
  $("#view").querySelectorAll('input[name="theme"]').forEach((el) =>
    el.addEventListener("change", () => setTheme(el.value)));
  $("#view").querySelectorAll(".setting").forEach((row) => {
    row.querySelectorAll("[data-k]").forEach((el) => {
      el.addEventListener("change", () => {
        const o = loadOverrides();
        o[row.dataset.id] = { ...(o[row.dataset.id] || {}), [el.dataset.k]: el.value.trim() || undefined };
        saveOverrides(o);
        if (el.dataset.k === "color") render();
      });
    });
  });
}

// ---------- Tom tilstand ----------
function renderWaiting() {
  $("#view").innerHTML = `
    <section class="empty">
      ${flower("pink", "happy", 120)}
      <p class="empty__text">Orkideene flytter snart inn her.</p>
      <p class="empty__sub">Venter på første måling fra stasjonen.</p>
      <a class="button" href="?demo">Se demoen</a>
    </section>`;
}

// ---------- Ramme ----------
function greetingFor(hour) {
  if (hour < 5) return "God natt";
  if (hour < 10) return "God morgen";
  if (hour < 17) return "Hei";
  return "God kveld";
}

function renderHeader(now = new Date()) {
  const day = now.toLocaleDateString("nb-NO", { weekday: "long", day: "numeric", month: "long" });
  $("#today").textContent = day.charAt(0).toUpperCase() + day.slice(1);
  $("#greeting").textContent = greetingFor(now.getHours());
  $("#mode").textContent = demo ? "Demo med oppdiktede målinger" : (!firebaseConfig.projectId ? "Firebase er ikke satt opp" : "");
}

function renderNav(route, hasData) {
  const dark = effectiveDark();
  const themeBtn = `<button class="pill-btn" id="theme-toggle" type="button"
      aria-label="${dark ? "Bytt til dag (lys)" : "Bytt til natt (mørk)"}">
      ${dark ? ICONS.sun : ICONS.moon}<span>${dark ? "Dag" : "Natt"}</span></button>`;
  const settingsBtn = route === "innstillinger" || !hasData ? "" :
    `<a class="pill-btn" href="#innstillinger">${ICONS.sliders}<span>Innstillinger</span></a>`;
  $("#nav").innerHTML = themeBtn + settingsBtn;
  $("#theme-toggle").addEventListener("click", () => setTheme(effectiveDark() ? "light" : "dark"));
}

function render() {
  flowerSeq = 0;
  renderHeader();
  const data = loadData();
  const route = location.hash.replace(/^#/, "");
  renderNav(route, !!data);
  if (!data) return renderWaiting();
  if (route.startsWith("plante/")) return renderDetail(data, decodeURIComponent(route.slice(7)));
  if (route === "innstillinger") return renderSettings(data);
  renderOverview(data);
}

applyTheme();
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) render(); });
setInterval(() => { if (!document.querySelector("input:focus, select:focus")) render(); }, 5 * 60e3);
render();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
