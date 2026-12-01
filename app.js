import { firebaseConfig } from "./firebase-config.js";

const params = new URLSearchParams(location.search);
const demo = params.has("demo");

function greetingFor(hour) {
  if (hour < 5) return "God natt";
  if (hour < 10) return "God morgen";
  if (hour < 17) return "Hei";
  return "God kveld";
}

function renderHeader(now = new Date()) {
  const day = now.toLocaleDateString("nb-NO", { weekday: "long", day: "numeric", month: "long" });
  document.getElementById("today").textContent = day.charAt(0).toUpperCase() + day.slice(1);
  document.getElementById("greeting").textContent = greetingFor(now.getHours());
}

function renderMode() {
  const el = document.getElementById("mode");
  if (demo) el.textContent = "Demo-modus";
  else if (!firebaseConfig.projectId) el.textContent = "Venter på oppsett av Firebase";
  else el.textContent = "";
}

renderHeader();
renderMode();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
