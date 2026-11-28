# Hörspielkiste

Kindgerechte Bedien-App für [Music Assistant](https://www.music-assistant.io/): Jedes Kind hat einen eigenen Bereich.
Der Bereich ist fest mit dem eigenen Deezer-Family-Kinderprofil und dem eigenen Lautsprecher (z. B. WiiM) verbunden.
Die App läuft als Home-Assistant-App lokal im Heimnetz. Es gibt keine Cloud und keinen Fernzugriff.

Status: **Grundgerüst (0.1.0)**. Der Auftrag steht in [`docs/AUFTRAG.md`](docs/AUFTRAG.md), den Stand der
zugrunde liegenden Installation beschreibt [`docs/PROJEKTSTAND.md`](docs/PROJEKTSTAND.md).

## Überblick

```
repository.yaml            HA-App-Repository (Name, URL, Maintainer)
hoerspielkiste/            HA-App-Ordner = Build-Kontext = komplettes Node-Projekt
  config.yaml              App-Definition (Port 8099, Optionen, Schema)
  Dockerfile, run.sh       Build auf dem Pi bzw. Start
  DOCS.md, CHANGELOG.md    Doku im HA-UI, Änderungsprotokoll
  icon.png, logo.png       eigens für dieses Projekt erstellt (Kiste mit Schallwellen)
  package.json, package-lock.json, tsconfig*.json, vite.config.ts, vitest.config.ts
  src/server/              Hono auf Node.js 22 (@hono/node-server)
  src/shared/              reine Logik und API-Vertrag (api-typen.ts), ohne Laufzeitabhängigkeiten
  web/src/<bereich>/       React-Oberfläche, Feature-Ordner mit logik.ts + Tests
  tests/                   Struktur-, Vertrags- und Datenschutztests
package.json               nur Weiterleitung der Skripte nach hoerspielkiste/
.github/workflows/ci.yml   CI: typecheck, test, build, Docker-Build (amd64 + arm64, ohne Push)
```

Der API-Vertrag zwischen Server und Oberfläche steht verbindlich in
[`hoerspielkiste/src/shared/api-typen.ts`](hoerspielkiste/src/shared/api-typen.ts). Änderungen nur dort und auf
beiden Seiten nachziehen.

## Lokale Entwicklung

Voraussetzung: Node.js 22 (siehe `.nvmrc`).

```sh
npm ci                 # installiert über postinstall auch hoerspielkiste/ (npm ci)
npm run typecheck
npm test               # Vitest, ohne Watch-Modus
npm run build          # Oberfläche nach hoerspielkiste/dist/web, Server nach hoerspielkiste/dist/server
```

Server lokal starten (mit erfundenen Beispieloptionen, nie mit echten Tokens im Repository):

```sh
cd hoerspielkiste
HOERSPIELKISTE_OPTIONS=/pfad/zu/test-options.json PORT=8099 npm start
```

Umgebungsvariablen des Servers:

| Variable | Standard | Bedeutung |
|---|---|---|
| `HOERSPIELKISTE_OPTIONS` | `/data/options.json` | Pfad zu den App-Optionen |
| `PORT` | `8099` | HTTP-Port |
| `HOERSPIELKISTE_WEB` | `dist/web` | Verzeichnis des Web-Builds |

Endpunkte in 0.1.0: `GET /api/health` → `{"status":"ok","version":"0.1.0"}`. Unbekannte Pfade unter `/api`
liefern 404 als JSON. Alle anderen Pfade liefern die Oberfläche (Fallback auf `index.html`).

Ungültige oder fehlende Optionen beenden den Server mit Exit-Code 1 und einer deutschen Meldung auf stderr. Die
Meldung nennt nur Optionspfad und Grund (z. B. `kinder[1].farbe`), nie Werte.

## Tests

- `src/server/konfiguration.test.ts`: gültige, fehlende und ungültige Optionen, Pfad-Überschreibung, Geheimnisfreiheit
- `src/server/app.test.ts`: Health, JSON-404 unter `/api`, statische Auslieferung mit Fallback (Fixture)
- `src/server/start.test.ts`: echter Prozessstart (Exit-Code ≠ 0 bei ungültigen Optionen, Health bei gültigen)
- `tests/struktur.test.ts`: exaktes Pinning, `config.yaml`-Struktur, HA-Dateien, Importe von `src/shared`,
  Datenschutz-Suche (IPv4, MAC-Adressen, Token-Muster, Beispielnamen)
- `tests/api-vertrag.test.ts`: Vollständigkeit des API-Vertrags
- `web/src/**`: Startlogik und Rendertests (jsdom)

`npm run build` prüft zusätzlich den Web-Build auf Verweise zu fremden Hosts (`scripts/pruefe-dist.mjs`).

## Build-Verfahren: Build auf dem Pi

Der HA-Supervisor baut die App beim Installieren direkt auf dem Pi aus diesem Repository. Build-Kontext ist der
App-Ordner `hoerspielkiste/` – deshalb liegt das komplette Node-Projekt (inkl. `package-lock.json`) in diesem Ordner.
Begründung:

- einfachstes robustes Verfahren: kein Image-Registry, kein Veröffentlichungs-Workflow, keine Zugangsdaten;
- reproduzierbar: festes Basis-Image `node:22.23.5-slim`, `npm ci` exakt nach `package-lock.json`;
- kein Nachladen aus Git während des Builds; nur das npm-Registry wird für `npm ci` benötigt;
- die CI baut das Dockerfile mit genau diesem Kontext für amd64 und arm64 (QEMU), ohne Push.

Das Wurzel-`package.json` enthält keine Abhängigkeiten, es leitet nur `npm ci`, `typecheck`, `test` und `build`
an `hoerspielkiste/` weiter.

## Repository-Sichtbarkeit

Der HA-Supervisor kann App-Repositories nur ohne Anmeldung klonen. Dieses Repository ist deshalb **öffentlich**
und enthält bewusst keine personenbezogenen Daten (keine Namen, IP- oder MAC-Adressen, Konto- oder Profilnamen) und
keine Zugangsdaten. Namen, Farben, Tokens, Player- und Instanz-IDs werden ausschließlich in den App-Optionen auf dem
eigenen System eingetragen. Ein Test durchsucht das Repository bei jedem Lauf nach IP-Adressen, MAC-Adressen und
Token-Mustern.

## ma_url: Adresse von Music Assistant

Standard ist `http://d5369777-music-assistant:8095`, der interne Hostname der offiziellen Music-Assistant-App im
Home-Assistant-Netz. Apps im selben Home Assistant erreichen sich darüber direkt, unabhängig von der IP des Pi.

Hostname prüfen:

1. In Home Assistant **Einstellungen → Apps → Music Assistant** öffnen.
2. In der App-Info den **Hostname** ablesen (bzw. den Slug in der Adresszeile, z. B. `.../d5369777_music_assistant/info`;
   der Hostname ist der Slug mit `-` statt `_`).
3. Weicht er ab, in den Optionen der Hörspielkiste `ma_url` auf `http://<hostname>:8095` setzen.

Alternative: die feste IP des Pi eintragen, also `http://<PI-IP>:8095` (`<PI-IP>` durch die eigene Adresse ersetzen,
die nur in den App-Optionen steht, nie im Repository).

## Music-Assistant-Client (`hoerspielkiste/src/server/ma/`)

- `verbindung.ts`: eine WebSocket-Verbindung (`ws://<host>:<port>/ws`, aus `ma_url` abgeleitet: http→ws, https→wss).
  Ablauf: Server-Info ohne `message_id` lesen → `auth` mit Token → Zustand `bereit`. Anfragen vor der Bereitschaft
  werden **sofort** mit `MaNichtVerbundenFehler` abgewiesen (keine Pufferung). Teilantworten (`partial: true`) werden
  zusammengefügt, `{error_code, details}` wird zu `MaBefehlsFehler`. Events werden an Listener verteilt.
  Reconnect mit exponentiellem Backoff (`backoff.ts`, Jitter), bei Auth-Fehler mit maximalem Backoff; offene Anfragen
  scheitern bei Abbruch sofort („Verbindung zu Music Assistant unterbrochen“). Zeitlimits für Handshake, Auth und
  Anfragen. Status: `getrennt | verbinde | authentifiziere | bereit | auth-fehler` plus Server-Info, Schema-Warnung,
  maskierter letzter Fehler und Zeitpunkt des nächsten Versuchs.
- `kind-client.ts`: Fassade pro Kind (Suche, Bibliothek, Wiedergabe) mit Player-/Queue-Schutz. Suche sendet immer
  `providers: [<Instanz des Kindes>]` und filtert zusätzlich. `play_media` immer mit `option: "replace"`,
  `shuffle: false`, ohne `radio_mode`, danach Autoplay aus. Crossfade wird nie gesendet.
- `admin-client.ts`: nutzt `ma_admin_token` ausschließlich für `music/sync`; ohne Token Status „nicht konfiguriert“.
- `fabrik.ts`: erzeugt aus den App-Optionen je Kind eine Verbindung und optional die Admin-Verbindung.
- `diagnose.ts`: Tabelle Befehl → OK/Fehler/übersprungen. Lesende Befehle laufen real; steuernde Befehle
  (Lautstärke = aktueller Wert, Autoplay aus, Abspieltest mit Test-URI, `music/sync`) nur mit `steuerndeBefehle: true`.
  `next`/`previous` und Favoriten werden immer übersprungen. Prüfungen: Queue-ID passt zu Player-ID,
  `provider_mappings` tragen `in_library`, Bibliotheksfilter unterscheidet die Kinder.
- `src/server/maskierung.ts`: zentrale Maskierung aller Tokens/PIN und von `token`/`access_token`-Feldern; alle Logs
  und Fehlertexte des Moduls laufen hindurch.
- `src/shared/ma-zugehoerigkeit.ts`, `src/shared/kind-zuordnung.ts`: Bibliotheksfilter (`provider_instance` +
  `in_library === true`, sonst sicher negativ), Instanz-Zugehörigkeit (primär `provider_mappings`, sonst exakte URI
  `<instanz>://<typ>/<id>`), Zuordnung Kind → Token/Player/Instanz.

### Befehle (alle in `befehle.ts`, je mit Quelle und Sicherheitsgrad)

Quelle: PyPI-Pakete `music-assistant-client` 1.7.0 (MA-2.10-Linie) und 1.8.1 sowie `music-assistant-models` 1.1.254;
der Server-Quellcode 2.10.13 ist dort nicht verfügbar. **[V]** im Quelltext gelesen, **[Z]** abgeleitet, **[?]** offen.

| Zweck | Befehl | Grad |
|---|---|---|
| Anmeldung | `auth` | V |
| Suche / Element | `music/search`, `music/item_by_uri` | V |
| Bibliothek | `music/artists/library_items`, `music/albums/library_items`, `music/audiobooks/library_items` | V |
| Alben eines Interpreten / Titel eines Albums | `music/artists/artist_albums`, `music/albums/album_tracks` | V |
| Verlauf | `music/recently_played_items`, `music/in_progress_items` | V |
| Favoriten | `music/favorites/add_item`, `music/favorites/remove_item` | V (Name), Wirkung pro Benutzer ? |
| Abgleich (Admin) | `music/sync` | V (Name), Admin-Recht Z |
| Player | `players/all`, `players/get`, `players/cmd/volume_set` | V |
| Queue | `player_queues/get`, `items`, `get_active_queue`, `play_media`, `play_pause`, `next`, `previous`, `stop`, `seek` | V |
| Autoplay aus | 2.10.x: `player_queues/dont_stop_the_music`; ab Schema 101: `player_queues/autoplay` | V |

### Offene Fragen MA-Client

- **O1 Autoplay:** In der 2.10-Linie heißt der Befehl `player_queues/dont_stop_the_music`
  (`dont_stop_the_music_enabled`); `player_queues/autoplay` (`autoplay_enabled`) verlangt Schema ≥ 101 (MA 2.11).
  Der Client wählt anhand der gemeldeten Schema-Version. Bestätigung über die Diagnose (Opt-in) am echten System.
- **O2 Schema-Version:** Laut `music-assistant-models` beginnt MA 2.10 bei Schema 32, MA 2.11 bei 87. Getesteter
  Bereich daher 32–86. Der genaue Wert von 2.10.13 ist ohne Server-Quellcode nicht sicher lesbar; die Diagnose und der
  Verbindungsstatus zeigen den echten Wert.
- **O3 `in_library`:** Das Feld existiert in `ProviderMapping` (`bool | None`). Fehlt es oder ist es `null`, zeigt der
  Filter nichts an, und die Diagnose meldet einen Fehler.
- **O4 Favoriten:** Funktionen gebaut, Schreibweg ins richtige Kinderprofil unverifiziert; Nutzung in der Oberfläche
  bleibt gesperrt, bis der Inhaber bestätigt.
- **O5 API-Vertrag:** `DiagnosePruefung` in `src/shared/api-typen.ts` kennt nur `ok: boolean` und `kind: KindId | null`.
  Der Status „übersprungen“ und die Unterscheidung Admin/allgemein der Diagnose lassen sich dort nicht abbilden.
  Die Zuordnung legt der Inhaber für Aufgabe 3 fest (Vertrag hier unverändert).
- Alles oben ist nur gegen einen gemockten WebSocket getestet. Das Verhalten gegen das echte MA 2.10.13 ist
  **ungeprüft**, bis der Inhaber die Diagnose am System ausführt.

## Offene Punkte

- Soll `kinder` genau zwei Einträge erzwingen? Derzeit: mindestens einer; `name`, `player_id` und
  `provider_instance` müssen je eindeutig sein (AK7).
- Soll `admin_pin` auf ein Format (z. B. 4–8 Ziffern) beschränkt werden? Derzeit: beliebiger nicht leerer Text.
- Die URL in `repository.yaml` geht von `mad-squirrel-labs/hoerspielkiste` aus; bei anderem Repository-Namen anpassen.
- Docker-Build auf dem Pi und Installation in Home Assistant sind noch nicht auf echter Hardware geprüft.
