# Änderungsprotokoll

Alle Änderungen der HA-App „Hörspielkiste“. Versionierung nach [SemVer](https://semver.org/lang/de/).

## 0.3.2

- Behoben: Cover wurden nicht angezeigt. MA 2.10 liefert Bilder nur noch unter `/imageproxy/<proxy_id>`;
  der alte Weg `/imageproxy?path=…` antwortet mit HTTP 400. Die App nutzt jetzt die `proxy_id` der Bilder.
- Sicherer: Der Browser übergibt dem Bildproxy nur noch die `proxy_id` (64 Hex-Zeichen), keine URL mehr.

## 0.3.1

- Behoben: Anmeldung bei Music Assistant scheiterte. MA 2.10 verlangt `message_id` auch beim `auth`-Befehl und
  schloss die Verbindung sonst sofort (Code 1000). Die App sendet jetzt `message_id` mit.

## 0.3.0

- Geändert: `admin_pin` ist jetzt Pflicht (4 bis 64 Zeichen). Ohne PIN startet die App nicht und meldet im
  Protokoll „admin_pin: fehlt – bitte in den App-Optionen eine PIN … setzen“. Damit sind Not-Stopp, Diagnose und
  Favoriten-Abgleich nie ohne Anmeldung vom Kinder-Tablet aus erreichbar.
  **Beim Update:** vor dem Neustart in den App-Optionen eine PIN eintragen.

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
