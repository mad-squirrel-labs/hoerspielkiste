# Änderungsprotokoll

Alle Änderungen der HA-App „Hörspielkiste“. Versionierung nach [SemVer](https://semver.org/lang/de/).

## 0.1.0

- Erstes Projektgerüst: Server (Hono auf Node.js 22) mit Health-Endpunkt `GET /api/health`.
- App-Optionen `ma_url`, `kinder`, `max_lautstaerke`, `admin_pin`, `ma_admin_token` mit Prüfung beim Start.
  Ungültige oder fehlende Optionen beenden die App mit einer deutschen Meldung im Protokoll (ohne Geheimnisse).
- Minimale Oberfläche mit Startzustand; Inhalte folgen in späteren Versionen.
