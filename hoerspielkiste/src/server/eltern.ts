import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { ELTERN_ZUGANG_GUELTIG_MINUTEN } from "../shared/api-typen.ts";

/** Fehlversuche pro Absender-IP, nach denen gesperrt wird. */
export const MAX_FEHLVERSUCHE = 5;
/** Erste Sperrdauer; jede weitere Sperre derselben IP verdoppelt sich. */
export const SPERRE_MS = 60_000;
/** Obergrenze jeder Sperre (Inhaberentscheidung 4). */
export const MAX_SPERRE_MS = 15 * 60_000;
/** Globale Obergrenze: so viele Fehlversuche (alle IPs zusammen) im Zeitfenster sperren global. */
export const GLOBAL_MAX_FEHLVERSUCHE = 20;
export const GLOBAL_FENSTER_MS = 15 * 60_000;
/** Höchstzahl gespeicherter Sitzungen bzw. IP-Einträge (Inhaberentscheidung 5). */
export const MAX_EINTRAEGE = 100;
export const SITZUNG_MS = ELTERN_ZUGANG_GUELTIG_MINUTEN * 60_000;

export type AnmeldeErgebnis =
  | { art: "ok"; sitzung: string; gueltigBis: number }
  | { art: "falsch" }
  | { art: "gesperrt"; bisMs: number }
  | { art: "keine-pin" };

interface IpEintrag {
  fehlversuche: number;
  sperren: number;
  gesperrtBis: number;
  zuletzt: number;
}

function hash(wert: string): Buffer {
  return createHash("sha256").update(wert, "utf8").digest();
}

function sperrdauer(sperren: number): number {
  return Math.min(MAX_SPERRE_MS, SPERRE_MS * 2 ** Math.max(0, sperren - 1));
}

/**
 * Eltern-Sitzungen nur im Arbeitsspeicher (nach Neustart ungültig). PIN nur als Hash, zeitkonstanter
 * Vergleich. Brute-Force-Bremse pro IP plus globale Obergrenze, jeweils mit wachsender Sperrzeit.
 * Sitzungs- und Sperrlisten sind auf MAX_EINTRAEGE begrenzt; Abgelaufenes wird bereinigt.
 */
export class ElternSitzungen {
  private readonly pinHash: Buffer | null;
  private readonly sitzungen = new Map<string, number>();
  private readonly ips = new Map<string, IpEintrag>();
  private globalFehler: number[] = [];
  private globalSperren = 0;
  private globalGesperrtBis = 0;
  private readonly jetzt: () => number;

  constructor(pin: string | undefined, jetzt: () => number = Date.now) {
    this.jetzt = jetzt;
    this.pinHash = pin ? hash(pin) : null;
  }

  get pinErforderlich(): boolean {
    return this.pinHash !== null;
  }

  /** Anzahl gespeicherter Einträge (für Tests der Obergrenze). */
  get groessen(): { sitzungen: number; ips: number } {
    return { sitzungen: this.sitzungen.size, ips: this.ips.size };
  }

  private bereinige(t: number): void {
    for (const [s, ablauf] of this.sitzungen) if (ablauf <= t) this.sitzungen.delete(s);
    for (const [ip, e] of this.ips) {
      if (e.gesperrtBis <= t && t - e.zuletzt > MAX_SPERRE_MS) this.ips.delete(ip);
    }
    this.globalFehler = this.globalFehler.filter((z) => t - z < GLOBAL_FENSTER_MS);
  }

  private static begrenze<V>(map: Map<string, V>): void {
    while (map.size > MAX_EINTRAEGE) {
      const aeltester = map.keys().next().value;
      if (aeltester === undefined) break;
      map.delete(aeltester);
    }
  }

  anmelden(pin: string, ip: string): AnmeldeErgebnis {
    if (this.pinHash === null) return { art: "keine-pin" };
    const t = this.jetzt();
    this.bereinige(t);
    if (t < this.globalGesperrtBis) return { art: "gesperrt", bisMs: this.globalGesperrtBis };
    const eintrag = this.ips.get(ip);
    if (eintrag && t < eintrag.gesperrtBis) return { art: "gesperrt", bisMs: eintrag.gesperrtBis };

    if (timingSafeEqual(hash(pin), this.pinHash)) {
      this.ips.delete(ip);
      const sitzung = randomBytes(32).toString("base64url");
      const gueltigBis = t + SITZUNG_MS;
      this.sitzungen.set(sitzung, gueltigBis);
      ElternSitzungen.begrenze(this.sitzungen);
      return { art: "ok", sitzung, gueltigBis };
    }

    const e = eintrag ?? { fehlversuche: 0, sperren: 0, gesperrtBis: 0, zuletzt: t };
    this.ips.delete(ip); // neu einfügen → Reihenfolge = zuletzt benutzt
    e.fehlversuche++;
    e.zuletzt = t;
    if (e.fehlversuche >= MAX_FEHLVERSUCHE) {
      e.fehlversuche = 0;
      e.sperren++;
      e.gesperrtBis = t + sperrdauer(e.sperren);
    }
    this.ips.set(ip, e);
    ElternSitzungen.begrenze(this.ips);

    this.globalFehler.push(t);
    if (this.globalFehler.length >= GLOBAL_MAX_FEHLVERSUCHE) {
      this.globalFehler = [];
      this.globalSperren++;
      this.globalGesperrtBis = t + sperrdauer(this.globalSperren);
    }
    return { art: "falsch" };
  }

  /** Gültig nur bei gesetzter PIN und bekannter, nicht abgelaufener Sitzung. */
  istGueltig(sitzung: string | undefined): boolean {
    return this.ablaufVon(sitzung) !== null;
  }

  /** Ablaufzeitpunkt (ms) einer gültigen Sitzung, sonst null. Abgelaufene Sitzungen werden entfernt. */
  ablaufVon(sitzung: string | undefined): number | null {
    if (this.pinHash === null || !sitzung) return null;
    const ablauf = this.sitzungen.get(sitzung);
    if (ablauf === undefined) return null;
    if (this.jetzt() >= ablauf) {
      this.sitzungen.delete(sitzung);
      return null;
    }
    return ablauf;
  }

  abmelden(sitzung: string | undefined): void {
    if (sitzung) this.sitzungen.delete(sitzung);
  }
}
