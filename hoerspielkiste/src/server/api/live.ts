/**
 * Live-Updates: leitet MA-Events (player_updated, queue_updated, queue_time_updated,
 * queue_items_updated) als Vertrags-Ereignisse an SSE-Clients weiter – nur für Player bzw. Queue des
 * jeweiligen Kindes. Es gibt KEIN periodisches Abfragen von MA; MA-Abfragen entstehen nur als Reaktion
 * auf Events (queue_items_updated) oder beim Verbinden eines Clients (Queue-Auflösung).
 */
import type { KindId, SseEreignis } from "../../shared/api-typen.ts";
import { maskiereTyptreu, type Logger, type Maskierer } from "../maskierung.ts";
import type { MaEreignis, MaPlayer, MaQueue, VerbindungsStatus } from "../ma/typen.ts";
import { alsAntwort, bildeFehlerAb, TEXTE } from "./fehler.ts";
import type { KindDienst } from "./kind-dienst.ts";

export type Sender = (e: SseEreignis) => void;

/** Vom Server selbst erzeugte ISO-Zeitstempel (nie aus MA-Daten, nie geheim). */
const SERVER_ZEITSTEMPEL: ReadonlySet<string> = new Set(["stand"]);

interface Abonnent {
  kind: KindId | null;
  senden: Sender;
}

function istObjekt(w: unknown): w is Record<string, unknown> {
  return typeof w === "object" && w !== null;
}

export class LiveHub {
  private readonly dienste: readonly KindDienst[];
  private readonly abonnenten = new Set<Abonnent>();
  private readonly log: Logger;
  private readonly maskierer: Maskierer;
  private readonly jetzt: () => number;
  private readonly abmelden: (() => void)[] = [];

  constructor(dienste: readonly KindDienst[], o: { logger: Logger; maskierer: Maskierer; jetzt: () => number }) {
    this.dienste = dienste;
    this.log = o.logger;
    this.maskierer = o.maskierer;
    this.jetzt = o.jetzt;
    for (const d of dienste) {
      const v = d.verbindung;
      this.abmelden.push(
        v.beiEreignis("player_updated", (e) => this.playerAktualisiert(d, e)),
        v.beiEreignis("queue_updated", (e) => this.queueAktualisiert(d, e)),
        v.beiEreignis("queue_time_updated", (e) => this.queueZeit(d, e)),
        v.beiEreignis("queue_items_updated", (e) => this.queueElemente(d, e)),
        v.beiStatusAenderung((s) => this.statusGeaendert(d, s)),
      );
    }
  }

  /** Meldet alle MA-Abonnements ab (z. B. beim Herunterfahren). */
  schliesse(): void {
    this.abmelden.splice(0).forEach((f) => f());
    this.abonnenten.clear();
  }

  get anzahlAbonnenten(): number {
    return this.abonnenten.size;
  }

  /** Neuer SSE-Client (kind=null: alle Kinder). Rückgabe meldet ab. */
  abonnieren(kind: KindId | null, senden: Sender): () => void {
    const a: Abonnent = { kind, senden };
    this.abonnenten.add(a);
    const betroffen = kind === null ? this.dienste : this.dienste.filter((d) => d.kindId === kind);
    senden(this.verbindungsEreignis(betroffen));
    for (const d of betroffen) {
      if (d.queueId === null && d.verbindung.status().zustand === "bereit") void this.loeseQueue(d);
    }
    return () => {
      this.abonnenten.delete(a);
    };
  }

  private verbindungsEreignis(dienste: readonly KindDienst[]): SseEreignis {
    const verbunden = dienste.length > 0 && dienste.every((d) => d.verbindung.status().zustand === "bereit");
    return verbunden ? { typ: "verbindung", maVerbunden: true } : { typ: "verbindung", maVerbunden: false, nachricht: TEXTE.maNichtErreichbar };
  }

  private sende(kind: KindId | null, e: SseEreignis): void {
    // Typtreu: Zahlen und der Server-Zeitstempel "stand" bleiben erhalten (Vertrag), Texte werden maskiert.
    const sicher = maskiereTyptreu(this.maskierer, e, SERVER_ZEITSTEMPEL);
    for (const a of this.abonnenten) {
      if (kind === null || a.kind === null || a.kind === kind) {
        try {
          a.senden(sicher);
        } catch (f) {
          this.log.warn("[SSE] Senden an einen Client fehlgeschlagen:", f);
        }
      }
    }
  }

  private async loeseQueue(d: KindDienst): Promise<void> {
    try {
      await d.aktiveQueueId();
    } catch (f) {
      this.log.warn(`[SSE] Queue für Kind ${d.kindId + 1} nicht ermittelbar:`, bildeFehlerAb(f, d.name, this.maskierer).detail);
    }
  }

  private gehoertZurQueue(d: KindDienst, e: MaEreignis): boolean {
    if (d.queueId === null) return false;
    const idImDatensatz = istObjekt(e.data) ? (e.data as { queue_id?: unknown }).queue_id : undefined;
    return e.object_id === d.queueId || idImDatensatz === d.queueId;
  }

  private playerAktualisiert(d: KindDienst, e: MaEreignis): void {
    const player = istObjekt(e.data) ? (e.data as unknown as MaPlayer) : null;
    const id = player?.player_id ?? e.object_id;
    if (id !== d.playerId || !player) return;
    d.letzterPlayer = player;
    this.sende(d.kindId, { typ: "player_status", kind: d.kindId, erreichbar: player.available !== false });
    if (typeof player.volume_level === "number") {
      this.sende(d.kindId, { typ: "lautstaerke", kind: d.kindId, lautstaerke: player.volume_level, maxLautstaerke: d.maxLautstaerke });
    }
  }

  private queueAktualisiert(d: KindDienst, e: MaEreignis): void {
    if (!this.gehoertZurQueue(d, e) || !istObjekt(e.data)) return;
    const daten = d.jetztAusQueueEvent(e.data as unknown as MaQueue);
    this.sende(d.kindId, { typ: "jetzt_laeuft", kind: d.kindId, daten });
  }

  private queueZeit(d: KindDienst, e: MaEreignis): void {
    if (!this.gehoertZurQueue(d, e)) return;
    const roh = typeof e.data === "number" ? e.data : istObjekt(e.data) ? (e.data as { elapsed_time?: unknown }).elapsed_time : undefined;
    if (typeof roh !== "number" || !Number.isFinite(roh) || roh < 0) return;
    const f = d.fortschritt;
    const wert = f.bezug === "folge" ? Math.min(f.dauerSekunden ?? Infinity, f.versatzSekunden + roh) : roh;
    this.sende(d.kindId, { typ: "fortschritt", kind: d.kindId, fortschrittSekunden: wert, stand: new Date(this.jetzt()).toISOString() });
  }

  private queueElemente(d: KindDienst, e: MaEreignis): void {
    if (!this.gehoertZurQueue(d, e)) return;
    d.letzteElemente = null;
    d.jetztLaeuft().then(
      (daten) => this.sende(d.kindId, { typ: "jetzt_laeuft", kind: d.kindId, daten }),
      (f: unknown) => {
        const fehler = bildeFehlerAb(f, d.name, this.maskierer);
        this.log.warn(`[SSE] Jetzt läuft für Kind ${d.kindId + 1} nicht ermittelbar:`, fehler.detail);
        // Kinder-Ereignis: ohne technisches Detail.
        this.sende(d.kindId, { typ: "fehler", kind: d.kindId, fehler: alsAntwort(fehler, false).fehler });
      },
    );
  }

  private statusGeaendert(d: KindDienst, s: VerbindungsStatus): void {
    if (s.zustand === "bereit") {
      d.queueId = null;
      if ([...this.abonnenten].some((a) => a.kind === null || a.kind === d.kindId)) void this.loeseQueue(d);
    }
    if (s.zustand !== "bereit" && s.zustand !== "getrennt" && s.zustand !== "auth-fehler") return;
    for (const a of this.abonnenten) {
      if (a.kind === null || a.kind === d.kindId) {
        const betroffen = a.kind === null ? this.dienste : [d];
        try {
          a.senden(this.verbindungsEreignis(betroffen));
        } catch (f) {
          this.log.warn("[SSE] Senden an einen Client fehlgeschlagen:", f);
        }
      }
    }
  }
}

/** Formatiert ein Vertrags-Ereignis als SSE-Nachricht. */
export function sseNachricht(e: SseEreignis): string {
  return `event: ${e.typ}\ndata: ${JSON.stringify(e)}\n\n`;
}

/** Abstand der Herzschläge an den Browser (hält die Verbindung offen; kein MA-Aufruf). */
export const HERZSCHLAG_MS = 25_000;

/** Baut eine SSE-Response für einen Abonnenten; räumt beim Schließen des Clients auf. */
export function sseAntwort(hub: LiveHub, kind: KindId | null, signal: AbortSignal | undefined, jetzt: () => number): Response {
  const encoder = new TextEncoder();
  let aufraeumen: (() => void) | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let offen = true;
      const schreibe = (e: SseEreignis) => {
        if (offen) controller.enqueue(encoder.encode(sseNachricht(e)));
      };
      const abmelden = hub.abonnieren(kind, schreibe);
      const herz = setInterval(() => schreibe({ typ: "herzschlag", stand: new Date(jetzt()).toISOString() }), HERZSCHLAG_MS);
      aufraeumen = () => {
        if (!offen) return;
        offen = false;
        clearInterval(herz);
        abmelden();
      };
      signal?.addEventListener("abort", () => {
        aufraeumen?.();
        try {
          controller.close();
        } catch {
          // bereits geschlossen
        }
      });
    },
    cancel() {
      aufraeumen?.();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
