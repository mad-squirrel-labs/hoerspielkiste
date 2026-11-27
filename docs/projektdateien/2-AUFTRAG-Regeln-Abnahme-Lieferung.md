## 6. Verbindliche Regeln

1. **Keine Simulation.** Die App zeigt nur Daten von MA. Status, Fortschritt und Cover kommen aus MA.
   - Fehler werden mit konkretem Grund auf Deutsch und kindgerecht angezeigt, z. B. „Der Lautsprecher von Kind 2
     antwortet nicht“, plus technisches Detail im Elternbereich.
   - Mock-Daten gibt es nur in Tests.
2. **Geheimnisse:**
   - Tokens und PIN stehen nur in den HA-App-Optionen.
   - Sie stehen nie im Repository, nie im Browser und nie in Logs, Fehlermeldungen oder API-Antworten.
3. **Durchsetzung serverseitig:**
   - Der Browser schickt nur `kind` + Aktion + Medien-URI.
   - Der Server ordnet `kind` → Token, Player und Provider-Instanz zu und weist alles andere mit 403 ab, z. B. eine
     fremde URI oder einen fremden Player.
4. **Nur Heimnetz:**
   - Der Server prüft die Absender-IP auf private Bereiche (RFC 1918, Loopback) und lehnt anderes ab.
   - Keine externen Requests außer zu MA. Cover lädt der Browser über die MA-Bildproxy-URL bzw. über den App-Server.
5. **Robustheit:**
   - Die WebSocket-Verbindung zu MA wird automatisch wiederhergestellt, mit Backoff.
   - Die App überlebt einen Neustart von MA, Pi oder Tablet ohne Eingriff.
6. **Keine Telemetrie, keine Fremd-CDNs.** Alles wird lokal ausgeliefert.
7. Abhängigkeiten werden mit exakten Versionen gepinnt, wie im Familienplaner.
8. **Öffentliches Repository:**
   - Keine personenbezogenen Daten im Repository: keine Namen der Kinder, keine echten IP- oder MAC-Adressen, keine
     Konto- oder Profilnamen.
   - Namen, Farben, Player-IDs und Instanz-IDs kommen ausschließlich aus den App-Optionen.
   - Tests und Screenshots verwenden erfundene Beispielnamen.

## 7. Schnittstelle zu Music Assistant

Siehe Anhang A (aus dem MA-Quellcode recherchiert). **Verbindlich ist die vom Server selbst generierte Doku unter
`http://<PI-IP>:8095/api-docs`.** MAD SQUIRREL hat keinen Zugriff auf das Heimnetz und muss daher:
- den MA-Zugriff in einem Modul `src/server/ma/` kapseln, mit typisierten Funktionen;
- Befehle und Antwortformen gegen den Quellcode bzw. das Paket der passenden MA-Version (2.10.x) prüfen;
- im README einen **Diagnose-Endpunkt** im Elternbereich beschreiben, mit dem der Inhaber auf dem echten System prüft,
  dass jeder benötigte Befehl funktioniert. Das Ergebnis wird als Tabelle „Befehl → OK/Fehler“ angezeigt, ohne
  Geheimnisse.

## 8. Abnahme

### 8.1 Automatisch (in CI, Pflicht)
- `npm run typecheck`, `npm test` und `npm run build` sind grün.
- Unit-Tests für:
  - Zuordnung Kind → Token, Player und Instanz, inklusive Abweisung fremder URIs und Player;
  - Bibliotheksfilter pro Instanz;
  - Lautstärkebegrenzung;
  - Privat-IP-Prüfung;
  - Reconnect-Logik;
  - Maskierung von Geheimnissen in Logs.
- UI-Tests: Startbildschirm, Bereich eines Kindes (Laden, Leer, Fehler, Daten), Jetzt-läuft-Leiste, Elternbereich mit
  PIN.
- Docker-Build der HA-App für `aarch64` in CI, z. B. per QEMU/buildx, ohne Push.

### 8.2 Beim Inhaber (Checkliste im README, Schritt für Schritt)
1. App-Repository in HA hinzufügen, App installieren, Optionen ausfüllen, starten.
2. In MA die Benutzer `kind1`/`kind2` anlegen, Filter setzen, Tokens erzeugen und in die App-Optionen eintragen.
3. Diagnose im Elternbereich: alle Befehle OK.
4. Kind 1: Bibi & Tina aus der Bibliothek starten → läuft auf WiiM Kind 1.
5. Kind 2: Die Fuchsbande starten → läuft auf WiiM Kind 2, Kind 1 läuft ungestört weiter.
6. Suche „Haferhorde“ im Bereich Kind 1 zeigt nur Treffer aus der Quelle von Kind 1. Eine Wiedergabe startet auf dem
   Lautsprecher von Kind 1.
7. Tablet sperren → beide laufen weiter. Entsperren → die Anzeige ist aktuell.
8. Lautstärke über das Maximum ziehen → bleibt beim Maximum.
9. MA-App in HA neu starten → die App verbindet sich selbst wieder und zeigt in der Zwischenzeit einen verständlichen
   Hinweis.
10. Aus einem Nicht-Heimnetz, z. B. über Mobilfunk, ist nichts erreichbar. Das ist durch die Architektur gegeben.

## 9. Lieferumfang

- Repository mit Code, Tests, CI und HA-App-Definition.
- `README.md` auf Deutsch:
  - Überblick und Architektur;
  - lokale Entwicklung;
  - Tests;
  - **Inbetriebnahme** für den Inhaber, klickgenau, mit HA-Begriffen („Einstellungen → Apps → App-Store → ⋮ →
    Repositories“);
  - Fehlerbehebung;
  - offene Punkte.
- `CLAUDE.md` mit Struktur und verbindlichen Regeln, im Stil von `agentfirm/CLAUDE.md`.
- Screenshots der Oberfläche mit Testdaten unter `docs/screenshots/`. Sie sind als Testdaten gekennzeichnet.
- Versionierung der HA-App nach SemVer. Jede Änderung, die der Inhaber installieren soll, erhöht `version` in
  `config.yaml` und bekommt einen Eintrag in `CHANGELOG.md`.

