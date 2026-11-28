/**
 * Zuordnung Kind → MA-Token, player_id und provider_instance. Reine Logik ohne Laufzeitabhängigkeiten.
 * Die Kind-ID ist – wie im API-Vertrag – der 0-basierte Index in der Optionsliste `kinder`.
 */

/** Strukturell kompatibel mit KindKonfiguration aus src/server/konfiguration.ts. */
export interface KindEintrag {
  readonly name: string;
  readonly maToken: string;
  readonly playerId: string;
  readonly providerInstance: string;
}

export interface KindZuordnung {
  readonly kindId: number;
  /** Anzeigename (nur für Diagnose/Logs, kommt aus den App-Optionen). */
  readonly name: string;
  readonly token: string;
  readonly playerId: string;
  readonly providerInstance: string;
}

/** Unbekanntes Kind – Meldung nennt nur die angefragte ID, nie Tokens. */
export class UnbekanntesKindFehler extends Error {
  readonly kindId: unknown;
  constructor(kindId: unknown) {
    super(`Unbekanntes Kind (ID ${String(kindId)}): in den App-Optionen ist kein solches Kind eingetragen.`);
    this.name = "UnbekanntesKindFehler";
    this.kindId = kindId;
  }
}

export function ordneKindZu(kinder: readonly KindEintrag[], kindId: number): KindZuordnung {
  const kind = Number.isInteger(kindId) && kindId >= 0 ? kinder[kindId] : undefined;
  if (kind === undefined) throw new UnbekanntesKindFehler(kindId);
  return Object.freeze({
    kindId,
    name: kind.name,
    token: kind.maToken,
    playerId: kind.playerId,
    providerInstance: kind.providerInstance,
  });
}

export function alleKindZuordnungen(kinder: readonly KindEintrag[]): KindZuordnung[] {
  return kinder.map((_, i) => ordneKindZu(kinder, i));
}
