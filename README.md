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

## Inbetriebnahme in Home Assistant

Schritt für Schritt, für Einsteiger. Alles geschieht im Browser in Home Assistant (HA).

1. **Einstellungen → Apps → App-Store → ⋮ → Repositories** öffnen (⋮ = die drei Punkte oben rechts).
2. Im Feld „Hinzufügen“ `https://github.com/mad-squirrel-labs/hoerspielkiste` eintragen und auf **Hinzufügen** tippen, dann **Schließen**.
3. Die Seite neu laden (F5). Im App-Store ganz unten erscheint der Abschnitt mit der App **„Hörspielkiste“**. Antippen → **Installieren**
   (der Bau auf dem Pi dauert einige Minuten).
4. Noch **nicht starten**. Zuerst Music Assistant einrichten (Abschnitt unten) und die Tokens bereithalten.
5. In der App den Reiter **Konfiguration** öffnen und die Optionen ausfüllen (Tabelle unten). Mit **Speichern** bestätigen.
6. Reiter **Info**: **Starten**. Optional **Beim Booten starten** an lassen (ist der Standard: `boot: auto`).
7. Im Reiter **Info** auf **Oberfläche öffnen** tippen oder im Browser `http://<PI-IP>:8099/` aufrufen.
   `<PI-IP>` ist die Adresse des Raspberry Pi im Heimnetz (steht nur bei dir, nie im Repository).

### Optionen (Quelle: `hoerspielkiste/config.yaml`)

| Option | Typ | Pflicht | Standard | Bedeutung | Platzhalterbeispiel |
|---|---|---|---|---|---|
| `ma_url` | URL | ja | `http://d5369777-music-assistant:8095` | Adresse von Music Assistant (siehe Abschnitt „ma_url“ weiter unten) | `http://<PI-IP>:8095` |
| `kinder` | Liste | ja | zwei Einträge (Kind 1, Kind 2) | Je Kind ein Eintrag mit den fünf Feldern darunter. Namen, `player_id` und `provider_instance` müssen je eindeutig sein | siehe YAML unten |
| `kinder[].name` | Text | ja | `Kind 1` / `Kind 2` | Anzeigename im Bereich des Kindes | `Kind 1` |
| `kinder[].farbe` | Farbe `#RRGGBB` | ja | `#3366CC` / `#CC6633` | Farbe des Bereichs | `#3366CC` |
| `kinder[].ma_token` | Passwort | ja | leer | Langlebiger Music-Assistant-Token des Benutzers `kind1` bzw. `kind2` | `<token-kind-1>` |
| `kinder[].player_id` | Text | ja | leer | ID des Lautsprechers dieses Kindes in Music Assistant | `<player-id-kind-1>` |
| `kinder[].provider_instance` | Text | ja | leer | Instanz-ID der Deezer-Quelle dieses Kindes, Form `deezer--<instanz>` | `<instanz-kind-1>` |
| `max_lautstaerke` | Zahl 0–100 | ja | `60` | Höchste Lautstärke, die die Kinder einstellen können | `60` |
| `admin_pin` | Passwort | **Pflicht** (ab 0.3.0) | leer → App startet nicht | PIN für den Elternbereich, 4–64 Zeichen (siehe dort) | `<pin>` |
| `ma_admin_token` | Passwort | optional | leer | Token eines MA-Admin-Benutzers, **nur** für den Favoriten-Abgleich | `<token-admin>` |

Hinweis: Leere Pflichtfelder (`ma_token`, `player_id`, `provider_instance`) sind die Standardwerte. Solange du sie nicht
ausfüllst, ist die App nicht benutzbar. Ungültige Optionen beenden die App mit einer deutschen Meldung im Protokoll
(Reiter **Protokoll**), ohne Werte zu nennen.

Beispiel (nur Platzhalter, in der HA-Oberfläche als YAML-Ansicht über ⋮ → **In YAML bearbeiten**):

```yaml
ma_url: "http://<PI-IP>:8095"
kinder:
  - name: "Kind 1"
    farbe: "#3366CC"
    ma_token: "<token-kind-1>"
    player_id: "<player-id-kind-1>"
    provider_instance: "deezer--<instanz-kind-1>"
  - name: "Kind 2"
    farbe: "#CC6633"
    ma_token: "<token-kind-2>"
    player_id: "<player-id-kind-2>"
    provider_instance: "deezer--<instanz-kind-2>"
max_lautstaerke: 60
admin_pin: "<pin>"
ma_admin_token: "<token-admin>"
```

## Music Assistant einrichten

Alle Klickpfade in diesem Abschnitt sind **nicht am echten System geprüft**; verbindlich ist die API-Beschreibung auf dem
laufenden Server unter `http://<PI-IP>:8095/api-docs` (dort `commands.json`, `openapi.json`, `schemas.json`).

1. **Benutzer anlegen:** In Music Assistant die Benutzerverwaltung öffnen (UNGEPRÜFT: vermutlich **Einstellungen → Benutzer**)
   und zwei Benutzer anlegen: `kind1` und `kind2`. Rolle jeweils **user** – keine Gäste (Gäste können keine langlebigen
   Tokens erzeugen) und keine Admins.
2. **Quellen-Filter:** Pro Benutzer nur die eigene Deezer-Quelle freigeben (`kind1` nur Quelle „Kind 1“, `kind2` nur Quelle
   „Kind 2“). UNGEPRÜFT: Ort der Einstellung in der MA-Oberfläche (Benutzerdetails).
3. **Player-Filter:** Pro Benutzer nur den eigenen Lautsprecher freigeben (`kind1` nur WiiM Kind 1, `kind2` nur WiiM Kind 2).
   UNGEPRÜFT: Ort der Einstellung.
4. **Explizite Inhalte:** `allow_explicit` für beide Benutzer **aus** lassen bzw. ausschalten (UNGEPRÜFT: Ort der Einstellung).
5. **Langlebige Tokens erzeugen:** Als `kind1` bzw. `kind2` anmelden und einen langlebigen Token erzeugen.
   **UNGEPRÜFT:** vermutlich unter **Einstellungen → Profil** (laut Client-Dokumentation, Anhang A.2 [?]). Der Token wird nur einmal
   angezeigt; sofort in die App-Option `kinder[].ma_token` des richtigen Kindes eintragen. Token nie in Chats, Tickets oder
   das Repository schreiben.
6. **Optional Admin-Token** (nur für den Favoriten-Abgleich): Token eines Admin-Benutzers in `ma_admin_token` eintragen.
7. **`player_id` ermitteln:** UNGEPRÜFT: in Music Assistant unter **Einstellungen → Player** den Lautsprecher des Kindes öffnen;
   die ID steht in den Player-Details. Alternativ (UNGEPRÜFT) liefert der MA-Befehl `players/all` die IDs, siehe `/api-docs` auf dem MA-Server; die Diagnose der App zeigt keine Player-IDs an.
8. **`provider_instance` ermitteln:** UNGEPRÜFT: unter **Einstellungen → Musikquellen** die Deezer-Quelle des Kindes öffnen
   (Anbieterdetails). Die Instanz-ID hat die Form `deezer--<instanz>`; die ganze Zeichenkette eintragen.

Danach in HA die App-Optionen speichern und die App neu starten.

## Elternbereich und Diagnose

Der Elternbereich ist vom Startbildschirm aus erreichbar. Stand des Codes:

- **PIN:** `admin_pin` ist Pflicht; die App fragt die PIN ab (`web/src/eltern/PinEingabe.tsx`). Die Sitzung gilt 15 Minuten
  (Cookie, nur im Heimnetz). Nach mehreren Fehlversuchen wird kurz gesperrt (`src/server/eltern.ts`, `eltern-routen.ts`).
- **Diagnose** (Bereich „Diagnose“): Tabelle mit den Spalten **Befehl**, **Status** (OK/Fehler; übersprungene Befehle erscheinen ebenfalls als „Fehler“, Grund im Detail) und **Detail**; die Details
  lassen sich per **Details anzeigen** aufklappen. Alle Texte laufen durch die Maskierung (`src/server/maskierung.ts`), es
  erscheinen keine Tokens oder PIN. Über die Oberfläche laufen nur lesende Prüfungen (`steuerndeBefehle: false`,
  `src/server/api/eltern-routen.ts`); steuernde Prüfungen wie der Abspieltest sind in der Oberfläche nicht auslösbar.
- **`admin_pin` ist Pflicht (ab 0.3.0):** Ohne gültige PIN (4–64 Zeichen) startet die App nicht und nennt den Grund im
  Protokoll (`src/server/konfiguration.ts`). Damit sind Not-Stopp, Diagnose und Abgleich nie ohne Anmeldung erreichbar.
- **`ma_admin_token`:** wird nur für den Favoriten-Abgleich (`music/sync`) verwendet (`src/server/ma/admin-client.ts`). Fehlt er, ist
  der Knopf **Favoriten jetzt abgleichen** nicht sichtbar; stattdessen steht dort ein Hinweis.
- **Gerätestart:** Unter **Gerätestart → „Dieses Gerät startet mit“** wählt man pro Gerät (im Browser gespeichert):
  Startbildschirm, Kind 1 oder Kind 2.
- **Not-Stopp** hält die Wiedergabe der Kinder an.

### Screenshots

Die Bilder sind **noch nicht erzeugt** (in der Entwicklungsumgebung gab es keinen Zugriff auf eine laufende Instanz mit Testdaten;
es gibt bewusst keine Platzhalterbilder). Erzeugen: siehe [`docs/screenshots/README.md`](docs/screenshots/README.md).
Erwartete Dateien, jeweils mit erfundenen Testdaten:

- `docs/screenshots/startbildschirm.png`
- `docs/screenshots/kinderbereich.png`
- `docs/screenshots/jetzt-laeuft.png`
- `docs/screenshots/elternbereich.png`

## Abnahme-Checkliste (beim Inhaber)

Nach Projektdatei 2, Abschnitt 8.2. **Nichts davon wurde bisher am echten System geprüft.**

- [ ] **1. App installieren:** HA → **Einstellungen → Apps → App-Store → ⋮ → Repositories** → Repository-URL hinzufügen → App „Hörspielkiste“
      **Installieren** → **Konfiguration** ausfüllen → **Starten**. *Erwartet:* Reiter **Protokoll** ohne Fehlermeldung, `http://<PI-IP>:8099/` zeigt den Startbildschirm.
- [ ] **2. Music Assistant vorbereiten:** In MA Benutzer `kind1`/`kind2` (Rolle user) anlegen, Quellen- und Player-Filter setzen,
      Tokens erzeugen, in die App-Optionen eintragen, speichern, App neu starten. *Erwartet:* Die App startet ohne Optionsfehler.
- [ ] **3. Diagnose:** Startbildschirm → **Elternbereich** → PIN eingeben (falls gesetzt) → Bereich **Diagnose** → **Diagnose starten** klicken. *Erwartet:* nach der Prüfung erscheint die Tabelle, Zeilen für lesende Prüfungen zeigen OK. Absichtlich übersprungene Befehle (Abspielen, Springen, Play/Pause, Stopp, Weiter, Zurück, Favorit setzen/entfernen; ggf. Filterprüfung bei weniger als zwei Kindern) zeigt die Oberfläche derzeit ebenfalls als „Fehler“, erkennbar am Detail (z. B. „würde die laufende Wiedergabe verändern“); das ist kein Einrichtungsfehler. Jede andere Zeile mit „Fehler“ ist einer.
- [ ] **4. Kind 1:** Bereich Kind 1 → „Bibi & Tina“ aus der Bibliothek antippen. *Erwartet:* Wiedergabe auf WiiM Kind 1.
- [ ] **5. Kind 2:** Zurück zum Startbildschirm → Bereich Kind 2 → „Die Fuchsbande“ starten. *Erwartet:* Wiedergabe auf WiiM Kind 2, Kind 1 läuft ungestört weiter.
- [ ] **6. Suche:** Bereich Kind 1 → Suche → „Haferhorde“. *Erwartet:* nur Treffer aus der Quelle von Kind 1; ein angetippter Treffer spielt auf dem Lautsprecher von Kind 1.
- [ ] **7. Tablet sperren:** Tablet-Bildschirm sperren, einige Minuten warten, entsperren. *Erwartet:* beide Wiedergaben laufen weiter, die Anzeige ist aktuell.
- [ ] **8. Maximale Lautstärke:** Im Bereich eines Kindes den Lautstärkeregler über das Maximum ziehen. *Erwartet:* Die Lautstärke bleibt bei `max_lautstaerke`.
- [ ] **9. MA neu starten:** HA → **Einstellungen → Apps → Music Assistant → Neu starten**. *Erwartet:* Die Hörspielkiste zeigt in der Zwischenzeit einen verständlichen Hinweis und verbindet sich danach selbst wieder.
- [ ] **10. Kein Zugriff von außen:** Mit dem Handy im Mobilfunk (WLAN aus) `http://<PI-IP>:8099/` öffnen. *Erwartet:* nichts erreichbar. Die App ist nur für das Heimnetz gedacht und bietet keinen Fernzugriff; die API-Routen (`/api…`) prüfen die Socket-Adresse auf Privat-IP (`src/server/api/heimnetz.ts`, `X-Forwarded-For` wird ignoriert). Das schützt **nicht** gegen Portfreigaben, Weiterleitungen oder Reverse-Proxys im Router/Heimnetz (UNGEPRÜFT: hinter einem lokalen Proxy erscheint dessen Privat-IP als Absender), und die statischen Seiten der Oberfläche werden ohne Heimnetz-Prüfung ausgeliefert. Deshalb keinen Port 8099 ins Internet freigeben; der Test dient der Bestätigung.

## Jährliche Token-Erneuerung

Langlebige MA-Tokens gelten **365 Tage** ohne Verlängerung. Ist das Ablaufdatum aus dem Token lesbar (JWT mit `exp`;
`src/server/api/token-ablauf.ts`), zeigt der Elternbereich **ab 30 Tagen vor Ablauf** den Hinweis „Token läuft bald ab“ mit dem Namen des Kindes.
Ist das Datum nicht ermittelbar, erscheint kein Hinweis – dann Erinnerung im Kalender setzen (ca. 11 Monate nach Erzeugung).

1. In Music Assistant als `kind1` bzw. `kind2` einen **neuen** Token erzeugen (UNGEPRÜFT: vermutlich **Einstellungen → Profil**).
2. In HA **Einstellungen → Apps → Hörspielkiste → Konfiguration** den `ma_token` des Kindes ersetzen, **Speichern**.
3. Reiter **Info → Neu starten**.
4. Elternbereich → **Diagnose**: alle lesenden Prüfungen OK (absichtlich übersprungene Befehle erscheinen derzeit als „Fehler“ mit Grund im Detail, siehe Checkliste Punkt 3).
5. Den alten Token in Music Assistant widerrufen (UNGEPRÜFT: vermutlich im selben Profilbereich).

## Android-App

Im Ordner `android/` liegt eine kleine eigene Android-App. Sie zeigt die Hörspielkiste ohne
Adressleiste und mit eigenem Symbol. Statusleiste und Android-Knöpfe bleiben sichtbar, der Inhalt beginnt darunter bzw. endet darüber. Technisch ist es eine WebView ohne Zusatzbibliotheken.

Warum keine Trusted Web Activity wie beim Familienplaner: Eine TWA braucht eine HTTPS-Adresse im Internet.
Die Hörspielkiste läuft bewusst nur im Heimnetz unter `http://<PI-IP>:8099`.

- **Erster Start:** Die App fragt einmal nach der Adresse, z. B. `http://<PI-IP>:8099`. Ohne Port wird 8099
  verwendet. Die Adresse liegt nur auf dem Gerät, nie im Repo.
- **Nicht erreichbar:** Es erscheint eine Seite mit „Erneut versuchen“ und „Adresse ändern“.
- **Fremde Links** öffnen im Browser. Die App zeigt nur Seiten der Hörspielkiste.
- **Fotos** lassen sich im Elternbereich über die normale Dateiauswahl hochladen.

### Bauen (GitHub Actions)

1. **Einmalig:** Unter Settings → Secrets and variables → Actions das Repository-Secret `ANDROID_KEY_PASSWORD`
   anlegen. Das ist ein selbst ausgedachtes, langes Passwort mit mindestens 12 Zeichen. Danach unter Actions
   den Workflow **„Android – Signierschlüssel erzeugen“** starten. Er legt `android/keystore.enc` verschlüsselt ab.
2. Der Workflow **„Android – APK bauen“** läuft bei jeder Änderung unter `android/` auf `main` oder von Hand.
   Er stellt die signierte APK als Release `android-<Nummer>` bereit.
3. **Installieren:** Die APK auf dem Tablet herunterladen und installieren. Dafür muss „Installation aus
   unbekannten Quellen“ für den Browser erlaubt sein. Neue Builds installieren sich als Update.

Pull Requests bauen die App nur unsigniert zur Prüfung.

Ohne eigenen Schlüssel (Schritt 1 nicht erledigt) signiert der Build mit einem **einmaligen Behelfsschlüssel**.
Die APK ist installierbar. Eine spätere APK lässt sich dann aber nur nach Deinstallation der alten installieren;
dabei geht die gespeicherte Adresse verloren. Weil die App nur die Oberfläche vom Pi anzeigt, ist ein App-Update
selten nötig. Neuerungen der Hörspielkiste kommen über das Update der HA-App.

### Kiosk-Tipps

1. Den Bildschirm-Timeout in den Android-Einstellungen (Display) verlängern.
2. Optional die **Bildschirmfixierung** nutzen (Übersicht → App-Symbol → Fixieren), damit Kinder die App nicht verlassen.
3. Optional im Elternbereich unter **Gerätestart → „Dieses Gerät startet mit“** Kind 1 oder Kind 2 einstellen.

Ohne App geht es weiter im Browser: `http://<PI-IP>:8099/` öffnen, dann Menü ⋮ → **Zum Startbildschirm hinzufügen**.

## Fehlerbehebung

**1. Music Assistant nicht erreichbar**
Ursache: falsche `ma_url`, Music Assistant gestoppt oder Hostname geändert.
1. HA → **Einstellungen → Apps → Music Assistant**: läuft die App? Sonst **Starten**.
2. Hostname ablesen (Abschnitt „ma_url“ unten) und `ma_url` ggf. auf `http://<PI-IP>:8095` setzen.
3. Hörspielkiste speichern und neu starten, Diagnose im Elternbereich prüfen.

**2. Token abgelaufen**
Ursache: 365 Tage sind um oder der Token wurde widerrufen; Diagnose meldet Fehler bei der Anmeldung.
1. Schritte aus „Jährliche Token-Erneuerung“ ausführen.
2. App neu starten, Diagnose prüfen.

**3. Lautsprecher antwortet nicht**
Ursache: WiiM aus, nicht im Netz oder falsche `player_id`.
1. Lautsprecher einschalten, LAN/WLAN prüfen.
2. In Music Assistant unter **Einstellungen → Player** prüfen, ob der Player verfügbar ist (UNGEPRÜFT: Pfad).
3. `player_id` des Kindes in den App-Optionen mit MA vergleichen, speichern, App neu starten.

**4. PIN vergessen**
Ursache: Die PIN wird nicht angezeigt, nur ihr Hash geprüft.
1. HA → **Einstellungen → Apps → Hörspielkiste → Konfiguration**.
2. `admin_pin` auf eine neue PIN ändern, **Speichern**.
3. **Info → Neu starten**. Danach die neue PIN verwenden.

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
- `admin_pin`: Pflicht, 4–64 Zeichen, beliebiger Text (kein reines Ziffernformat erzwungen).
- Die URL in `repository.yaml` geht von `mad-squirrel-labs/hoerspielkiste` aus; bei anderem Repository-Namen anpassen.
- Docker-Build auf dem Pi und Installation in Home Assistant sind noch nicht auf echter Hardware geprüft.
- Tests A–E (Hörtests am echten System, Projektdatei 4) stehen aus und liegen beim Inhaber.
- Automatische Wiedergabe (Autoplay) ist am echten System zu verifizieren (O1); der Code schaltet sie nach jedem Start aus.
- Backup zusätzlich auf USB-Stick oder Netzwerkspeicher einrichten (bisher nur lokale tägliche Backups).
- Token-UI-Pfad in Music Assistant (vermutlich Einstellungen → Profil) ist UNGEPRÜFT, ebenso die Pfade für Benutzer, Filter, Player-ID und Instanz-ID.
- Favoriten-Herz: im Code vorhanden, aber abgeschaltet (`FAVORITEN_SCHREIBEN_VERIFIZIERT = false` in `src/server/app.ts`); Schreibweg ins richtige Kinderprofil ungeprüft (O4).
- Diagnose: Absichtlich übersprungene steuernde Befehle werden als „Fehler“ statt „übersprungen“ angezeigt (nur Darstellung).
- Screenshots unter `docs/screenshots/` fehlen noch.
