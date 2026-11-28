import { ENDPUNKTE, SSE_EREIGNIS_TYPEN, type SseEreignis } from "../../../../src/shared/api-typen";
import { backoffMs, istObjekt } from "./logik";

/** Minimale Schnittstelle einer EventSource (in Tests durch eine Fake-Klasse ersetzt). */
export interface EventQuelle {
  onopen: ((ev: Event) => void) | null;
  onerror: ((ev: Event) => void) | null;
  addEventListener(typ: string, fn: (ev: MessageEvent) => void): void;
  close(): void;
}
export type EventQuelleKlasse = new (url: string) => EventQuelle;

export interface LiveHandler {
  ereignis: (e: SseEreignis) => void;
  verbunden: (verbunden: boolean) => void;
}

/** Prüft ein empfangenes SSE-Datenfeld grob gegen den Vertrag. */
export function parseEreignis(typ: string, daten: string): SseEreignis | null {
  if (!(SSE_EREIGNIS_TYPEN as readonly string[]).includes(typ)) return null;
  let wert: unknown;
  try {
    wert = JSON.parse(daten);
  } catch {
    return null;
  }
  if (!istObjekt(wert)) return null;
  // Der Typ steht in "event:"; im Datenfeld darf er fehlen.
  return { ...wert, typ } as SseEreignis;
}

/**
 * Eine EventSource auf /api/ereignisse mit Wiederverbindung (Backoff 1, 2, 5, 10, 30 s).
 * "getrennt" wird erst nach einem Fehler gemeldet und erst nach bestätigtem onopen wieder aufgehoben,
 * damit der Hinweis nicht bei jedem Versuch flackert.
 */
export class LiveVerbindung {
  private quelle: EventQuelle | null = null;
  private versuch = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private beendet = false;
  private readonly Klasse: EventQuelleKlasse;
  private readonly handler: LiveHandler;

  constructor(Klasse: EventQuelleKlasse, handler: LiveHandler) {
    this.Klasse = Klasse;
    this.handler = handler;
  }

  starten(): void {
    this.beendet = false;
    if (this.quelle || this.timer) return;
    this.verbinden();
  }

  /** Bei Sichtbarwerden: sofort neu verbinden, falls gerade keine Verbindung besteht. */
  sicherstellen(): void {
    if (this.beendet || this.quelle) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.verbinden();
  }

  beenden(): void {
    this.beendet = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.quelle?.close();
    this.quelle = null;
  }

  private verbinden(): void {
    const q = new this.Klasse(ENDPUNKTE.ereignisse.pfad);
    this.quelle = q;
    q.onopen = () => {
      this.versuch = 0;
      this.handler.verbunden(true);
    };
    q.onerror = () => {
      if (this.quelle !== q) return;
      q.close();
      this.quelle = null;
      this.handler.verbunden(false);
      if (this.beendet) return;
      const warte = backoffMs(this.versuch);
      this.versuch++;
      this.timer = setTimeout(() => {
        this.timer = null;
        if (!this.beendet) this.verbinden();
      }, warte);
    };
    for (const typ of SSE_EREIGNIS_TYPEN) {
      q.addEventListener(typ, (ev) => {
        const e = parseEreignis(typ, typeof ev.data === "string" ? ev.data : "");
        if (e) this.handler.ereignis(e);
      });
    }
  }
}
