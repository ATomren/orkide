# Orkideene 🌸

En liten app som viser hvordan orkideene har det: hvem er glade, hvem er tørste, og hvem er ute på vanningstur.

- **Pucker** under hver potte veier planten og sender vekten med Bluetooth.
- **Stasjonen** (ESP32) lytter, måler lys/temperatur/luftfuktighet og sender alt til Firebase.
- **Appen** (denne nettsiden) leser fra Firebase og avgjør humøret. Legg den på Hjem-skjermen på iPaden.

Demo uten maskinvare: legg til `?demo` i adressen.

## Filer

| Fil | Hva |
|---|---|
| `index.html`, `styles.css`, `app.js` | Selve appen |
| `firebase-config.js` | Offentlig web-konfigurasjon for Firebase |
| `sw.js`, `manifest.webmanifest`, `icons/` | Gjør at den oppfører seg som en app og virker uten nett |
