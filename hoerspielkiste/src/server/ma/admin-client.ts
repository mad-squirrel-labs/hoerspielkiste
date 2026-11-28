/**
 * Admin-Fassade (R6): nutzt ma_admin_token AUSSCHLIESSLICH für music/sync.
 * Andere Befehle werden ohne Senden abgewiesen. Ohne Admin-Verbindung liefert sync
 * den Status „nicht konfiguriert“ – es wird nie ein Kinder-Token verwendet.
 */
import { ADMIN_ERLAUBTE_BEFEHLE, MA_BEFEHLE } from "./befehle.ts";
import { MaZugriffsFehler } from "./fehler.ts";
import type { AbgleichErgebnis, MedienTyp } from "./typen.ts";
import type { MaAnfrager } from "./verbindung.ts";

export const ADMIN_NICHT_KONFIGURIERT_GRUND =
  "Kein ma_admin_token in den App-Optionen eingetragen; der Favoriten-Abgleich ist deshalb nicht verfügbar.";

export class AdminClient {
  private readonly anfrager: MaAnfrager | null;
  constructor(anfrager: MaAnfrager | null) {
    this.anfrager = anfrager;
  }

  get konfiguriert(): boolean {
    return this.anfrager !== null;
  }

  /** Einziger Weg, über die Admin-Verbindung zu senden; prüft die Erlaubnisliste. */
  private sendeErlaubt(command: string, args: Record<string, unknown>): Promise<unknown> {
    if (!ADMIN_ERLAUBTE_BEFEHLE.has(command)) {
      return Promise.reject(
        new MaZugriffsFehler(`Die Admin-Verbindung darf nur den Favoriten-Abgleich ausführen, nicht „${command}“.`),
      );
    }
    if (this.anfrager === null) return Promise.reject(new MaZugriffsFehler(ADMIN_NICHT_KONFIGURIERT_GRUND));
    return this.anfrager.sende(command, args);
  }

  /** Startet music/sync (optional begrenzt auf Provider-Instanzen/Medientypen). */
  async sync(optionen: { providers?: readonly string[]; mediaTypes?: readonly MedienTyp[] } = {}): Promise<AbgleichErgebnis> {
    if (this.anfrager === null) return { status: "nicht konfiguriert", grund: ADMIN_NICHT_KONFIGURIERT_GRUND };
    const args: Record<string, unknown> = {};
    if (optionen.providers) args.providers = [...optionen.providers];
    if (optionen.mediaTypes) args.media_types = [...optionen.mediaTypes];
    await this.sendeErlaubt(MA_BEFEHLE.abgleich, args);
    return { status: "gestartet" };
  }

  /** Für andere Befehle gesperrt (R6) – existiert, damit Fehlbenutzung zur Laufzeit klar abgewiesen wird. */
  sendeBefehl(command: string, args: Record<string, unknown> = {}): Promise<unknown> {
    return this.sendeErlaubt(command, args);
  }
}
