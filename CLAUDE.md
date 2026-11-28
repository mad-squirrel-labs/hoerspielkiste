# CLAUDE.md – Hörspielkiste

## Zweck
- Lokale, kindgerechte Bedien-App für Hörspiele, ausgeliefert als Home-Assistant-App (Add-on).
- Zwei Kinderbereiche, fest an je ein Deezer-Profil bzw. eine MA-Provider-Instanz und einen Player gebunden („Kind 1“, „Kind 2“).
- Der Server hält die MA-Tokens und spricht per WebSocket mit Music Assistant (MA). Nur Heimnetz.

## Struktur
- `repository.yaml` – HA-App-Repository-Metadaten.
- `README.md` – Projektüberblick; `hoerspielkiste/DOCS.md` – Doku der App.
- `hoerspielkiste/` – die HA-App und zugleich das Node-Projekt (Build-Kontext des Supervisors).
  - `config.yaml` – App-Konfiguration, Optionen und `version`.
  - `CHANGELOG.md` – Änderungsprotokoll.
  - `Dockerfile`, `run.sh` – Container-Build und Start.
  - `scripts/pruefe-dist.mjs` – Prüfung des Builds (keine fremden Hosts, keine Testnamen).
  - `src/server/` – HTTP-Server: `app.ts`, `konfiguration.ts` (App-Optionen), `eltern.ts`, `maskierung.ts` (Geheimnisse).
  - `src/server/api/` – Routen für Kinder und Elternbereich, Heimnetz-Prüfung, Fehlerabbildung.
  - `src/server/ma/` – gesamter Music-Assistant-Zugriff: Verbindung, Backoff, Befehle, Kind-/Admin-Client, Diagnose.
  - `src/shared/` – Typen und reine Zuordnungslogik für Server und Web.
  - `web/src/` – React-Oberfläche, je Bereich ein Ordner (`kind`, `folgen`, `suche`, `jetztlaeuft`, `eltern`, `start`, `gemeinsam`).
  - `tests/` – Server-, API- und MA-Tests (`tests/ma/mock-ma.ts` = Mock, nur für Tests).
- `docs/` – Auftrag und Projektstand; `docs/projektdateien/` – Projektdateien 1–4.
- `.github/workflows/ci.yml` – CI.

## Befehle
Im Wurzelverzeichnis (leiten an `hoerspielkiste/` weiter):
- `npm run typecheck` – Typprüfung Server, Web und Tests.
- `npm test` – alle Tests (ohne Watch-Modus).
- `npm run build` – Produktions-Build inkl. `pruefe-dist`.

## Konventionen
- Feature-Ordner `web/src/<bereich>/` mit `logik.ts` und `logik.test.ts` (Komponententests daneben).
- `src/shared` enthält reine Logik ohne Laufzeitabhängigkeiten (keine Imports von Paketen).
- MA-Zugriff (WebSocket) nur über `src/server/ma`.
- UI-Texte und Fachbegriffe auf Deutsch, ebenso die `aria`-Beschriftungen.
- Abhängigkeiten exakt gepinnt (kein `^`, kein `~`; `.npmrc`: `save-exact=true`).
- SemVer: Jede installierbare Änderung erhöht `version` in `hoerspielkiste/config.yaml` und bekommt einen Eintrag in `hoerspielkiste/CHANGELOG.md`. Reine Doku wie diese Datei nicht.

## Verbindliche Regeln
1. **Keine Simulation.** Nur Daten von MA; Status, Fortschritt und Cover kommen aus MA. Mocks nur in Tests. Fehler mit konkretem Grund kindgerecht auf Deutsch (z. B. „Der Lautsprecher von Kind 2 antwortet nicht“), technisches Detail im Elternbereich.
2. **Geheimnisse.** Tokens und PIN nur in den HA-App-Optionen; nie im Repo, Browser, in Logs, Fehlermeldungen oder API-Antworten.
3. **Durchsetzung serverseitig.** Der Browser schickt nur `kind`, Aktion und Medien-URI. Der Server ordnet `kind` → Token, Player und Provider-Instanz zu; fremde URI oder fremder Player → 403.
4. **Nur Heimnetz.** Absender-IP muss RFC 1918 oder Loopback (z. B. 127.0.0.1) sein, sonst Ablehnung. Keine externen Requests außer zu MA; Cover über MA-Bildproxy bzw. App-Server.
5. **Robustheit.** Automatischer Reconnect zu MA mit Backoff; die App übersteht Neustart von MA, Pi oder Tablet ohne Eingriff.
6. **Keine Telemetrie, keine Fremd-CDNs.** Alles wird lokal ausgeliefert.
7. **Abhängigkeiten exakt gepinnt.**
8. **Öffentliches Repo.** Keine personenbezogenen Daten: keine Kindernamen, keine echten IP- oder MAC-Adressen, keine Konto- oder Profilnamen. Namen, Farben, Player-IDs und Instanz-IDs nur aus den App-Optionen. Tests und Screenshots mit erfundenen Namen; Platzhalter wie `<PI-IP>`, `deezer--<instanz-kind-1>`.

### Zusatzregeln
- **Leere `admin_pin`** sperrt Not-Stopp, Diagnose und Favoriten-Abgleich absichtlich. Das ist kein Fehler und darf nicht „repariert“ werden.
  - **Offen (Abweichung):** Der Code in `hoerspielkiste/src/server/api/eltern-routen.ts` lässt ohne `admin_pin` den Elternbereich samt dieser Funktionen offen (Auftrag 4.3: „hinter admin_pin, falls gesetzt“). Der Inhaber entscheidet; bis dahin gilt der Auftragstext oben.
- **MA-API:** Verbindlich sind die `/api-docs` des laufenden MA-Servers (`commands.json`, `openapi.json`, `schemas.json`); Anhang A (`docs/projektdateien/3-AUFTRAG-Anhang-A-MusicAssistant-API.md`) ist nur Recherche.
- Bestehende Tests bleiben grün; vor Abschluss laufen `npm run typecheck`, `npm test` und `npm run build`.
