# Änderungsprotokoll

Alle Änderungen der HA-App „Hörspielkiste“. Versionierung nach [SemVer](https://semver.org/lang/de/).

## 0.2.0

- Behoben: Geheimnisse (`ma_token` je Kind, `ma_admin_token`, `admin_pin`) werden jetzt auch in erfolgreichen
  JSON-Antworten unter `/api/` maskiert (bisher nur in Fehlern und im Protokoll). Das gilt für alle Textwerte,
  auch verschachtelt; Schlüssel, Zahlen und Struktur bleiben unverändert. Leere Geheimnisse lösen keine Maskierung aus.
- Behoben: Im Elternbereich sind die technischen Diagnose-Details je Befehl standardmäßig eingeklappt und lassen
  sich per Klick, Enter oder Leertaste aufklappen („Technische Details zu <Befehl> anzeigen“). Die Tabelle
  „Befehl → OK/Fehler“ bleibt als Übersicht sichtbar.
- Dokumentation (`DOCS.md`) mit Optionen, Elternbereich, Maskierung und Verhalten bei leerer `admin_pin` abgeglichen.

## 0.1.0

- Erstes Projektgerüst: Server (Hono auf Node.js 22) mit Health-Endpunkt `GET /api/health`.
- App-Optionen `ma_url`, `kinder`, `max_lautstaerke`, `admin_pin`, `ma_admin_token` mit Prüfung beim Start.
  Ungültige oder fehlende Optionen beenden die App mit einer deutschen Meldung im Protokoll (ohne Geheimnisse).
- Minimale Oberfläche mit Startzustand; Inhalte folgen in späteren Versionen.
