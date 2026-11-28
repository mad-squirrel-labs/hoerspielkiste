/** Typisierte Fehler des MA-Moduls (R4). Texte auf Deutsch, nie mit Token oder PIN. */

export class MaFehler extends Error {
  constructor(nachricht: string) {
    super(nachricht);
    this.name = new.target.name;
  }
}

/** MA hat einen Befehl mit {error_code, details} abgelehnt. */
export class MaBefehlsFehler extends MaFehler {
  readonly command: string;
  readonly errorCode: number;
  readonly details: string;
  constructor(command: string, errorCode: number, details: string) {
    super(`Music Assistant hat den Befehl „${command}“ abgelehnt (Fehlercode ${errorCode}): ${details}`);
    this.command = command;
    this.errorCode = errorCode;
    this.details = details;
  }
}

export class MaAuthFehler extends MaFehler {
  constructor(details: string) {
    super(`Anmeldung bei Music Assistant fehlgeschlagen: ${details}. Bitte den MA-Token in den App-Optionen prüfen.`);
  }
}

export class MaVerbindungAbgebrochenFehler extends MaFehler {
  readonly command: string | undefined;
  constructor(command?: string, grund?: string, neuVerbinden = true) {
    super(
      `Verbindung zu Music Assistant unterbrochen${command ? ` (Befehl „${command}“)` : ""}` +
        `${grund ? `: ${grund}` : ""}.${neuVerbinden ? " Es wird automatisch neu verbunden." : ""}`,
    );
    this.command = command;
  }
}

export class MaZeitueberschreitungFehler extends MaFehler {
  readonly vorgang: string;
  constructor(vorgang: string, ms: number) {
    super(`Zeitüberschreitung: Music Assistant hat auf „${vorgang}“ nicht innerhalb von ${ms} ms geantwortet.`);
    this.vorgang = vorgang;
  }
}

export class MaNichtVerbundenFehler extends MaFehler {
  readonly command: string;
  constructor(command: string, zustand: string) {
    super(`Music Assistant ist nicht verbunden (Zustand: ${zustand}); Befehl „${command}“ wurde nicht gesendet.`);
    this.command = command;
  }
}

/** Kind-Funktion mit fremder player_id/queue_id oder Admin-Verbindung mit unerlaubtem Befehl. */
export class MaZugriffsFehler extends MaFehler {}

/** Ungültige Eingabe (z. B. Lautstärke außerhalb 0–100) – es wurde nichts gesendet. */
export class MaEingabeFehler extends MaFehler {}

/** Ungültige ma_url o. Ä. */
export class MaKonfigurationsFehler extends MaFehler {}
