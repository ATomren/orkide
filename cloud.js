// Snakker med Firestore og Firebase-innlogging via deres vanlige REST-API (ingen SDK, ingen byggesteg).
// Den samme filen brukes av appen i nettleseren og av test-stasjonen i Node.
import { firebaseConfig as C } from "./firebase-config.js";

const ROOT = `projects/${C.projectId}/databases/(default)/documents`;
const BASE = `https://firestore.googleapis.com/v1/${ROOT}`;

// ---------- Oversetting mellom Firestore-verdier og vanlige JS-verdier ----------
export function decode(v) {
  if (v == null) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return v.booleanValue;
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return Date.parse(v.timestampValue);
  if ("mapValue" in v) return decodeFields(v.mapValue.fields);
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(decode);
  return null;
}
export const decodeFields = (fields = {}) =>
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, decode(v)]));

export function encode(x) {
  if (x === null || x === undefined) return { nullValue: null };
  if (typeof x === "boolean") return { booleanValue: x };
  if (typeof x === "number") return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (typeof x === "string") return { stringValue: x };
  if (Array.isArray(x)) return { arrayValue: { values: x.map(encode) } };
  return { mapValue: { fields: encodeFields(x) } };
}
export const encodeFields = (o) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, encode(v)]));

const idOf = (name) => name.split("/").pop();
export const docName = (path) => `${ROOT}/${path}`;

// ---------- Innlogging (bare for den som setter opp, og for stasjonen) ----------
let session = null; // { idToken, refreshToken, expiresAt, uid, email }
let persist = null; // funksjon som lagrer refreshToken (nettleseren bruker localStorage)
let extraHeaders = {};

/** Node-skript må late som de er appen, fordi nøkkelen er begrenset til github.io. */
export function setExtraHeaders(h) { extraHeaders = h; }
export function onSessionChange(fn) { persist = fn; }
export const currentUser = () => session && { uid: session.uid, email: session.email };

async function post(url, body, form = false) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json", ...extraHeaders },
    body: form ? new URLSearchParams(body) : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
  return data;
}

export async function signIn(email, password) {
  const d = await post(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${C.apiKey}`,
    { email, password, returnSecureToken: true });
  session = { idToken: d.idToken, refreshToken: d.refreshToken, uid: d.localId, email: d.email,
    expiresAt: Date.now() + (Number(d.expiresIn) - 60) * 1000 };
  persist?.(session.refreshToken, session.email);
  return currentUser();
}

export async function resume(refreshToken, email) {
  const d = await post(`https://securetoken.googleapis.com/v1/token?key=${C.apiKey}`,
    { grant_type: "refresh_token", refresh_token: refreshToken }, true);
  session = { idToken: d.id_token, refreshToken: d.refresh_token, uid: d.user_id, email,
    expiresAt: Date.now() + (Number(d.expires_in) - 60) * 1000 };
  persist?.(session.refreshToken, email);
  return currentUser();
}

export function signOut() { session = null; persist?.(null, null); }

async function authHeader() {
  if (!session) return {};
  if (Date.now() > session.expiresAt) await resume(session.refreshToken, session.email);
  return { Authorization: `Bearer ${session.idToken}` };
}

// ---------- Lesing og skriving ----------
async function api(url, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...extraHeaders, ...(await authHeader()), ...(init.headers || {}) },
  });
  if (res.status === 404) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Alle dokumenter i en samling: [{ id, ...felter }] */
export async function list(collection) {
  const out = [];
  let token = "";
  do {
    const d = await api(`${BASE}/${collection}?pageSize=300${token ? `&pageToken=${token}` : ""}&key=${C.apiKey}`);
    for (const doc of d?.documents || []) out.push({ id: idOf(doc.name), ...decodeFields(doc.fields) });
    token = d?.nextPageToken || "";
  } while (token);
  return out;
}

export async function get(path) {
  const d = await api(`${BASE}/${path}?key=${C.apiKey}`);
  return d ? { id: idOf(d.name), ...decodeFields(d.fields) } : null;
}

/** Mange dokumenter i én forespørsel. Manglende dokumenter blir null. */
export async function getMany(paths) {
  if (!paths.length) return [];
  const results = await api(`${BASE}:batchGet?key=${C.apiKey}`, {
    method: "POST",
    body: JSON.stringify({ documents: paths.map(docName) }),
  });
  const byName = new Map();
  for (const r of results || []) {
    if (r.found) byName.set(r.found.name, { id: idOf(r.found.name), ...decodeFields(r.found.fields) });
  }
  return paths.map((p) => byName.get(docName(p)) || null);
}

/** Oppdater bare de feltene som er gitt (lager dokumentet hvis det mangler). */
export async function update(path, fields) {
  const mask = Object.keys(fields).map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join("&");
  return api(`${BASE}/${path}?${mask}&key=${C.apiKey}`, {
    method: "PATCH",
    body: JSON.stringify({ fields: encodeFields(fields) }),
  });
}

export async function remove(path) {
  return api(`${BASE}/${path}?key=${C.apiKey}`, { method: "DELETE" });
}

/** Flere skrivinger samlet (brukes av stasjonen): writes i Firestores eget format. */
export async function commit(writes) {
  return api(`${BASE}:commit?key=${C.apiKey}`, { method: "POST", body: JSON.stringify({ writes }) });
}

// ---------- Datamodellen ----------
// pucks/{puck}              siste måling fra hver puck   { t, g, v }
// readings/{puck}_{dag}     alle målinger én UTC-dag     { puck, day, points: [{ t, g, v }] }
// plants/{plant}            hva brukeren har bestemt     { name, color, puck, since, order }
// window/latest             vinduet                      { t, lux, tempC, rh }

export const utcDay = (t) => new Date(t).toISOString().slice(0, 10);

/** Skrivinger som legger til målinger for én puck (grupperes per dag). */
export function readingWrites(puck, points) {
  const byDay = new Map();
  for (const p of points) {
    const day = utcDay(p.t);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(p);
  }
  const writes = [...byDay].map(([day, pts]) => ({
    update: { name: docName(`readings/${puck}_${day}`), fields: encodeFields({ puck, day }) },
    updateMask: { fieldPaths: ["puck", "day"] },
    updateTransforms: [{ fieldPath: "points", appendMissingElements: { values: pts.map(encode) } }],
  }));
  const last = points[points.length - 1];
  writes.push({
    update: { name: docName(`pucks/${puck}`), fields: encodeFields({ t: last.t, g: last.g, v: last.v }) },
  });
  return writes;
}

const HISTORY_DAYS = 35;
const oldDays = new Map(); // dokument-sti -> målinger for ferdige dager

/** Hent alt appen trenger: planter, pucker, vinduet og målinger for de siste 35 dagene. */
export async function loadAll(now = Date.now()) {
  const [plantsRaw, pucks, win] = await Promise.all([list("plants"), list("pucks"), get("window/latest")]);
  const plants = plantsRaw
    .filter((p) => p.puck)
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || String(a.name).localeCompare(String(b.name), "nb"));
  const days = [];
  for (let i = HISTORY_DAYS - 1; i >= 0; i--) days.push(utcDay(now - i * 86400e3));
  const fresh = new Set([utcDay(now), utcDay(now - 86400e3)]); // eldre dager er ferdige og hentes bare én gang
  const paths = plants.flatMap((p) => days.map((d) => `readings/${p.puck}_${d}`));
  const need = paths.filter((p) => fresh.has(p.slice(-10)) || !oldDays.has(p));
  const got = need.length ? await getMany(need) : [];
  need.forEach((p, i) => { if (!fresh.has(p.slice(-10))) oldDays.set(p, got[i]); });
  const byPath = new Map(need.map((p, i) => [p, got[i]]));
  const docs = paths.map((p) => (byPath.has(p) ? byPath.get(p) : oldDays.get(p)));
  const readings = {};
  plants.forEach((p, i) => {
    const pts = docs.slice(i * days.length, (i + 1) * days.length).flatMap((d) => d?.points || []);
    readings[p.id] = pts
      .filter((r) => r && typeof r.t === "number" && r.t >= (p.since || 0))
      .sort((a, b) => a.t - b.t);
  });
  return { plants, pucks, readings, window: win, now };
}
