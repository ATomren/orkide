# Orkideene 🌸

En liten app som viser hvordan orkideene har det: hvem er glade, hvem er tørste, og hvem er ute på vanningstur.

- **Pucker** under hver potte veier planten og sender vekten med Bluetooth.
- **Stasjonen** (ESP32) lytter, måler lys/temperatur/luftfuktighet og sender alt til Firebase.
- **Appen** (denne nettsiden) leser fra Firebase og avgjør humøret. Legg den på Hjem-skjermen på iPaden.

Demo uten maskinvare: legg til `?demo` i adressen.

## Test-stasjon

`tools/fake-station.mjs` sender målinger til Firestore akkurat slik den ekte stasjonen skal, så appen kan testes uten maskinvare.
Passordet til stasjons-brukeren hentes fra Macens nøkkelring, aldri fra en fil. Legg det inn én gang:

```
security add-generic-password -a stasjon@orkide.invalid -s orkide-station -w
```

```
node tools/fake-station.mjs historikk   # 5 dager med målinger
node tools/fake-station.mjs vann        # potta blir vannet
node tools/fake-station.mjs borte       # potta løftes av
node tools/fake-station.mjs kjor 30     # ny måling hvert 30. sekund
```

## Data i Firestore

| Dokument | Innhold | Skrives av |
|---|---|---|
| `pucks/{puck}` | siste måling fra pucken | stasjonen |
| `readings/{puck}_{dag}` | alle målinger én UTC-dag | stasjonen |
| `window/latest` | lys, temperatur, luftfuktighet | stasjonen |
| `plants/{id}` | navn, farge, puck, `since` (ny potte) | eieren, via Innstillinger |

Reglene står i `firestore.rules` (lim inn i Firebase-konsollen).

## Filer

| Fil | Hva |
|---|---|
| `index.html`, `styles.css`, `app.js` | Selve appen |
| `engine.js` | Humør-motoren: vanninger, tørr/våt, dager til tørst |
| `cloud.js` | Firestore og innlogging (REST, ingen SDK) |
| `demo.js` | Oppdiktede data for `?demo` |
| `firebase-config.js` | Offentlig web-konfigurasjon for Firebase |
| `sw.js`, `manifest.webmanifest`, `icons/` | Gjør at den oppfører seg som en app og virker uten nett |
