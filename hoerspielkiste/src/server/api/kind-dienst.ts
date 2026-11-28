/**
 * Serverseitiger Kontext eines Kindes: Zuordnung (Token über die eigene MA-Verbindung, player_id,
 * provider_instance), Queue-Auflösung per player_queues/get_active_queue und "Jetzt läuft".
 */
import type { JetztLaeuft, KindId, MedienEintrag } from "../../shared/api-typen.ts";
import type { KindClient } from "../ma/kind-client.ts";
import { MA_BEFEHLE } from "../ma/befehle.ts";
import { MaBefehlsFehler } from "../ma/fehler.ts";
import type { MaEreignis, MaMedienElement, MaPlayer, MaQueueElement, VerbindungsStatus } from "../ma/typen.ts";
import { zerlegeMaUri, type MaProviderMapping } from "../../shared/ma-zugehoerigkeit.ts";
import { ApiFehler, TEXTE } from "./fehler.ts";
import { baueJetztLaeuft, type Fortschritt } from "./jetzt-laeuft.ts";
import { alsMedienEintrag, instanzMapping, type MaElementErweitert } from "./medien.ts";

/** Ereignisquelle einer MA-Verbindung (MaVerbindung erfüllt das). */
export interface EreignisQuelle {
  beiEreignis(name: string, listener: (e: MaEreignis) => void): () => void;
  beiStatusAenderung(listener: (s: VerbindungsStatus) => void): () => void;
  status(): VerbindungsStatus;
}

export interface KindMaZugang {
  readonly kindId: number;
  readonly client: KindClient;
  readonly verbindung: EreignisQuelle;
}

export const MAX_URI_LAENGE = 500;

export class KindDienst {
  readonly kindId: KindId;
  /** Anzeigename aus den App-Optionen (für kindgerechte Meldungen). */
  readonly name: string;
  readonly client: KindClient;
  readonly verbindung: EreignisQuelle;
  readonly maxLautstaerke: number;
  private readonly maBasis: string;
  private readonly jetzt: () => number;
  /** Token des Kindes – nur für den serverseitigen Bildproxy, nie serialisiert (privates Feld). */
  readonly #token: string;

  /** Per get_active_queue ermittelte Queue-ID (nie einfach = player_id angenommen). */
  queueId: string | null = null;
  /** Zuletzt bekannter Player (aus players/get oder player_updated). */
  letzterPlayer: MaPlayer | null = null;
  /** Zuletzt bekannte Queue-Elemente (für den Folge-Fortschritt). */
  letzteElemente: MaQueueElement[] | null = null;
  /** Fortschritts-Bezug für queue_time_updated. */
  fortschritt: Fortschritt = { bezug: "titel", fortschrittSekunden: null, dauerSekunden: null, versatzSekunden: 0 };

  constructor(o: { zugang: KindMaZugang; name: string; token: string; maxLautstaerke: number; maBasis: string; jetzt: () => number }) {
    this.#token = o.token;
    this.kindId = o.zugang.kindId;
    this.client = o.zugang.client;
    this.verbindung = o.zugang.verbindung;
    this.name = o.name;
    this.maxLautstaerke = o.maxLautstaerke;
    this.maBasis = o.maBasis;
    this.jetzt = o.jetzt;
  }

  /** Nur serverseitig: Bildproxy (Authorization an MA) und lokale Ablaufermittlung. */
  serverToken(): string {
    return this.#token;
  }

  get playerId(): string {
    return this.client.kind.playerId;
  }

  get instanz(): string {
    return this.client.kind.providerInstance;
  }

  eintrag(e: MaElementErweitert): MedienEintrag {
    return alsMedienEintrag(e, this.kindId, this.maBasis, this.instanz);
  }

  /**
   * Ermittelt die aktive Queue des Kinder-Players. Laut Anhang A entspricht die Queue-ID der Player-ID;
   * liefert get_active_queue eine andere Queue (Player gruppiert/synchronisiert), wird mit 403 abgebrochen.
   */
  async aktiveQueueId(): Promise<string> {
    const queue = await this.client.wiedergabe.aktiveQueue(this.playerId);
    if (!queue || typeof queue.queue_id !== "string" || queue.queue_id === "") {
      this.queueId = null;
      throw new ApiFehler(503, "PLAYER_NICHT_ERREICHBAR", TEXTE.playerAntwortetNicht(this.name), "MA meldet keine aktive Queue für den Lautsprecher.");
    }
    if (queue.queue_id !== this.playerId) {
      // Z. B. Lautsprecher in einer Gruppe: die aktive Queue gehört einem anderen Player → nie steuern.
      this.queueId = null;
      throw new ApiFehler(403, "VERBOTEN", TEXTE.fremdeQueue(this.name), "Die aktive Queue gehört nicht zum Player dieses Kindes (Gruppe/Sync).");
    }
    this.queueId = queue.queue_id;
    return queue.queue_id;
  }

  /** true, wenn die von MA gemeldete aktive Queue die eigene des Kinder-Players ist (Queue-ID = player_id). */
  istEigeneQueue(queueId: unknown): queueId is string {
    return typeof queueId === "string" && queueId === this.playerId;
  }

  /**
   * Prüft eine Medien-URI per music/item_by_uri mit dem Token des Kindes (Inhaberentscheidung 1):
   * erlaubt nur, wenn provider_mappings die Instanz des Kindes enthalten. Sonst 403.
   */
  async pruefeUri(uri: unknown): Promise<{ element: MaMedienElement; mapping: MaProviderMapping }> {
    if (typeof uri !== "string" || uri.length === 0 || uri.length > MAX_URI_LAENGE || !zerlegeMaUri(uri)) {
      throw new ApiFehler(400, "UNGUELTIGE_ANFRAGE", "Dieses Hörspiel kenne ich nicht.", "Ungültige oder fehlende Medien-URI.");
    }
    const verboten = (detail: string) => new ApiFehler(403, "VERBOTEN", TEXTE.verboten(this.name), detail);
    let element: MaMedienElement | null;
    try {
      element = await this.client.anfrager.sende<MaMedienElement | null>(MA_BEFEHLE.elementPerUri, { uri });
    } catch (e) {
      if (e instanceof MaBefehlsFehler) throw verboten(`MA kennt die URI für dieses Kind nicht: ${e.message}`);
      throw e;
    }
    const mapping = instanzMapping(element, this.instanz);
    if (!element || !mapping) throw verboten("Die URI hat keine Provider-Zuordnung zur Quelle dieses Kindes.");
    return { element, mapping };
  }

  /** Jetzt läuft: players/get, get_active_queue, player_queues/items – alles aus MA. */
  async jetztLaeuft(): Promise<JetztLaeuft> {
    const w = this.client.wiedergabe;
    const player = await w.player(this.playerId);
    this.letzterPlayer = player;
    const aktiv = await w.aktiveQueue(this.playerId);
    // Fremde (Gruppen-)Queue wird weder gelesen noch angezeigt.
    const queue = aktiv && this.istEigeneQueue(aktiv.queue_id) ? aktiv : null;
    this.queueId = queue?.queue_id ?? null;
    let elemente: MaQueueElement[] | null = null;
    if (queue && this.queueId && queue.current_item) {
      elemente = await w.queueElemente(this.queueId, 500, 0);
    }
    this.letzteElemente = elemente;
    const { daten, fortschritt } = baueJetztLaeuft({
      kind: this.kindId,
      player,
      queue: queue ?? null,
      elemente,
      maxLautstaerke: this.maxLautstaerke,
      jetzt: this.jetzt(),
      eintrag: (e) => this.eintrag(e),
    });
    this.fortschritt = fortschritt;
    return daten;
  }

  /** Jetzt läuft aus einem queue_updated-Event (ohne weitere MA-Abfrage). */
  jetztAusQueueEvent(queue: Parameters<typeof baueJetztLaeuft>[0]["queue"]): JetztLaeuft {
    const { daten, fortschritt } = baueJetztLaeuft({
      kind: this.kindId,
      player: this.letzterPlayer,
      queue,
      elemente: this.letzteElemente,
      maxLautstaerke: this.maxLautstaerke,
      jetzt: this.jetzt(),
      eintrag: (e) => this.eintrag(e),
    });
    this.fortschritt = fortschritt;
    return daten;
  }
}
