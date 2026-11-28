/**
 * Fassade pro Kind (R11–R14), aufgeteilt in Suche, Bibliothek und Wiedergabe.
 * Alle Befehle laufen über die Verbindung mit dem Token DIESES Kindes.
 *
 * Player-/Queue-Schutz: erlaubt sind nur die player_id des Kindes und als queue_id die player_id
 * sowie Queue-IDs, die get_active_queue(player_id des Kindes) über diese Fassade geliefert hat.
 * Verstöße werfen MaZugriffsFehler, bevor etwas gesendet wird.
 */
import {
  elementGehoertZurInstanz,
  filtereBibliothek,
  uriGehoertZurInstanz,
  zerlegeMaUri,
} from "../../shared/ma-zugehoerigkeit.ts";
import { AUTOPLAY_NEU_AB_SCHEMA, MA_BEFEHLE } from "./befehle.ts";
import { MaEingabeFehler, MaZugriffsFehler } from "./fehler.ts";
import type { MaMedienElement, MaPlayer, MaQueue, MaQueueElement, MaSuchergebnis, MedienTyp } from "./typen.ts";
import type { MaAnfrager } from "./verbindung.ts";

/** Wählt den Autoplay-Befehl passend zur Schema-Version (O1). */
export function autoplayBefehl(schema: number | undefined): string {
  return typeof schema === "number" && schema >= AUTOPLAY_NEU_AB_SCHEMA ? MA_BEFEHLE.autoplayNeu : MA_BEFEHLE.autoplay210;
}

export interface KindDaten {
  /** Bezeichnung ohne Geheimnisse (für Fehlermeldungen), z. B. „Kind 1“. */
  readonly name: string;
  readonly playerId: string;
  readonly providerInstance: string;
}

const SUCH_KATEGORIEN = ["artists", "albums", "tracks", "playlists", "radio", "audiobooks", "podcasts"] as const;

class KindKontext {
  readonly bekannteQueues = new Set<string>();
  readonly anfrager: MaAnfrager;
  readonly kind: KindDaten;
  constructor(anfrager: MaAnfrager, kind: KindDaten) {
    this.anfrager = anfrager;
    this.kind = kind;
    this.bekannteQueues.add(kind.playerId);
  }

  pruefePlayer(playerId: string): void {
    if (playerId !== this.kind.playerId) {
      throw new MaZugriffsFehler(`Zugriff verweigert: Dieser Lautsprecher gehört nicht zu ${this.kind.name}.`);
    }
  }

  pruefeQueue(queueId: string): void {
    if (!this.bekannteQueues.has(queueId)) {
      throw new MaZugriffsFehler(`Zugriff verweigert: Diese Warteschlange gehört nicht zu ${this.kind.name}.`);
    }
  }
}

function alsListe<T>(wert: unknown): T[] {
  if (Array.isArray(wert)) return wert as T[];
  if (typeof wert === "object" && wert !== null && Array.isArray((wert as { items?: unknown }).items)) {
    return (wert as { items: T[] }).items;
  }
  return [];
}

function pruefeLimit(limit: number): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) {
    throw new MaEingabeFehler("Ungültiges Limit: erwartet wird eine ganze Zahl von 1 bis 5000.");
  }
  return limit;
}

export interface SuchOptionen {
  mediaTypes: readonly MedienTyp[];
  limit?: number;
}

/** Suche: immer providers:[Instanz des Kindes] und Nachfilterung (R12). */
export class KindSuche {
  private readonly k: KindKontext;
  constructor(k: KindKontext) {
    this.k = k;
  }

  async suche(begriff: string, optionen: SuchOptionen): Promise<MaSuchergebnis> {
    const text = begriff.trim();
    if (text === "") throw new MaEingabeFehler("Der Suchbegriff ist leer.");
    if (optionen.mediaTypes.length === 0) throw new MaEingabeFehler("Mindestens ein Medientyp ist nötig.");
    const instanz = this.k.kind.providerInstance;
    const roh = await this.k.anfrager.sende<Record<string, unknown>>(MA_BEFEHLE.suche, {
      search_query: text,
      media_types: [...optionen.mediaTypes],
      limit: pruefeLimit(optionen.limit ?? 25),
      library_only: false,
      providers: [instanz],
    });
    const ergebnis = {} as MaSuchergebnis;
    for (const kategorie of SUCH_KATEGORIEN) {
      ergebnis[kategorie] = alsListe<MaMedienElement>(roh?.[kategorie]).filter((e) => elementGehoertZurInstanz(e, instanz));
    }
    return ergebnis;
  }

  /** Element per URI; Elemente fremder Instanzen werden als Zugriffsfehler abgewiesen. */
  async elementPerUri(uri: string): Promise<MaMedienElement> {
    const element = await this.k.anfrager.sende<MaMedienElement>(MA_BEFEHLE.elementPerUri, { uri });
    if (!element || !elementGehoertZurInstanz(element, this.k.kind.providerInstance)) {
      throw new MaZugriffsFehler(`Zugriff verweigert: Dieses Element gehört nicht zur Quelle von ${this.k.kind.name}.`);
    }
    return element;
  }
}

export interface ListenOptionen {
  limit?: number;
  offset?: number;
  favorite?: boolean;
  orderBy?: string;
}

/** Bibliothekslisten, Verlauf und Favoriten. Listen werden pro Instanz gefiltert (R15a). */
export class KindBibliothek {
  private readonly k: KindKontext;
  constructor(k: KindKontext) {
    this.k = k;
  }

  private async liste(befehl: string, optionen: ListenOptionen): Promise<MaMedienElement[]> {
    const args: Record<string, unknown> = {
      limit: pruefeLimit(optionen.limit ?? 500),
      offset: optionen.offset ?? 0,
    };
    if (optionen.favorite !== undefined) args.favorite = optionen.favorite;
    if (optionen.orderBy !== undefined) args.order_by = optionen.orderBy;
    const roh = await this.k.anfrager.sende<unknown>(befehl, args);
    return filtereBibliothek(alsListe<MaMedienElement>(roh), this.k.kind.providerInstance);
  }

  interpreten(optionen: ListenOptionen = {}): Promise<MaMedienElement[]> {
    return this.liste(MA_BEFEHLE.bibliothekInterpreten, optionen);
  }

  alben(optionen: ListenOptionen = {}): Promise<MaMedienElement[]> {
    return this.liste(MA_BEFEHLE.bibliothekAlben, optionen);
  }

  hoerbuecher(optionen: ListenOptionen = {}): Promise<MaMedienElement[]> {
    return this.liste(MA_BEFEHLE.bibliothekHoerbuecher, optionen);
  }

  /** Alben eines Interpreten aus der Quelle des Kindes (nur Elemente der eigenen Instanz). */
  async albenEinesInterpreten(itemId: string, providerInstanzOderDomain: string): Promise<MaMedienElement[]> {
    const roh = await this.k.anfrager.sende<unknown>(MA_BEFEHLE.albenEinesInterpreten, {
      item_id: itemId,
      provider_instance_id_or_domain: providerInstanzOderDomain,
    });
    return alsListe<MaMedienElement>(roh).filter((e) => elementGehoertZurInstanz(e, this.k.kind.providerInstance));
  }

  /** Titel eines Albums (nur Elemente der eigenen Instanz). */
  async titelEinesAlbums(itemId: string, providerInstanzOderDomain: string): Promise<MaMedienElement[]> {
    const roh = await this.k.anfrager.sende<unknown>(MA_BEFEHLE.titelEinesAlbums, {
      item_id: itemId,
      provider_instance_id_or_domain: providerInstanzOderDomain,
      in_library_only: false,
    });
    return alsListe<MaMedienElement>(roh).filter((e) => elementGehoertZurInstanz(e, this.k.kind.providerInstance));
  }

  async zuletztGespielt(limit = 20, mediaTypes?: readonly MedienTyp[]): Promise<MaMedienElement[]> {
    const args: Record<string, unknown> = { limit: pruefeLimit(limit) };
    if (mediaTypes) args.media_types = [...mediaTypes];
    return alsListe<MaMedienElement>(await this.k.anfrager.sende<unknown>(MA_BEFEHLE.zuletztGespielt, args));
  }

  async inBearbeitung(limit = 20): Promise<MaMedienElement[]> {
    return alsListe<MaMedienElement>(
      await this.k.anfrager.sende<unknown>(MA_BEFEHLE.inBearbeitung, { limit: pruefeLimit(limit) }),
    );
  }

  /** O4: gebaut, in der Oberfläche gesperrt, bis der Inhaber den Schreibweg bestätigt. */
  async favoritSetzen(uri: string): Promise<void> {
    if (uri.trim() === "") throw new MaEingabeFehler("Die URI ist leer.");
    await this.k.anfrager.sende(MA_BEFEHLE.favoritSetzen, { item: uri });
  }

  /** O4: siehe favoritSetzen. */
  async favoritEntfernen(mediaType: MedienTyp, libraryItemId: string | number): Promise<void> {
    await this.k.anfrager.sende(MA_BEFEHLE.favoritEntfernen, { media_type: mediaType, library_item_id: libraryItemId });
  }
}

/** Player, Queue und Wiedergabe mit Player-/Queue-Schutz (R13, R14). */
export class KindWiedergabe {
  private readonly k: KindKontext;
  constructor(k: KindKontext) {
    this.k = k;
  }

  /** players/all, gefiltert auf den Player des Kindes. */
  async alleEigenenPlayer(): Promise<MaPlayer[]> {
    const liste = alsListe<MaPlayer>(await this.k.anfrager.sende<unknown>(MA_BEFEHLE.playerAlle));
    return liste.filter((p) => p.player_id === this.k.kind.playerId);
  }

  async player(playerId: string = this.k.kind.playerId): Promise<MaPlayer> {
    this.k.pruefePlayer(playerId);
    return this.k.anfrager.sende<MaPlayer>(MA_BEFEHLE.playerHolen, { player_id: playerId });
  }

  /** Lautstärke als Ganzzahl 0–100; Begrenzung auf max_lautstaerke macht der Aufrufer. */
  async lautstaerkeSetzen(playerId: string, lautstaerke: number): Promise<void> {
    this.k.pruefePlayer(playerId);
    if (!Number.isInteger(lautstaerke) || lautstaerke < 0 || lautstaerke > 100) {
      throw new MaEingabeFehler("Ungültige Lautstärke: erwartet wird eine ganze Zahl von 0 bis 100.");
    }
    await this.k.anfrager.sende(MA_BEFEHLE.lautstaerkeSetzen, { player_id: playerId, volume_level: lautstaerke });
  }

  async queue(queueId: string): Promise<MaQueue> {
    this.k.pruefeQueue(queueId);
    return this.k.anfrager.sende<MaQueue>(MA_BEFEHLE.queueHolen, { queue_id: queueId });
  }

  async queueElemente(queueId: string, limit = 50, offset = 0): Promise<MaQueueElement[]> {
    this.k.pruefeQueue(queueId);
    return alsListe<MaQueueElement>(
      await this.k.anfrager.sende<unknown>(MA_BEFEHLE.queueElemente, { queue_id: queueId, limit: pruefeLimit(limit), offset }),
    );
  }

  /** Aktive Queue des Kinder-Players; deren ID wird für weitere Queue-Befehle zugelassen. */
  async aktiveQueue(playerId: string = this.k.kind.playerId): Promise<MaQueue | null> {
    this.k.pruefePlayer(playerId);
    const queue = await this.k.anfrager.sende<MaQueue | null>(MA_BEFEHLE.aktiveQueue, { player_id: playerId });
    if (queue && typeof queue.queue_id === "string") this.k.bekannteQueues.add(queue.queue_id);
    return queue ?? null;
  }

  /**
   * Spielt Medien ab: immer option 'replace', shuffle false, ohne radio_mode; danach Autoplay aus.
   * Crossfade wird nie gesendet.
   */
  async abspielen(queueId: string, media: string | readonly string[]): Promise<void> {
    this.k.pruefeQueue(queueId);
    const liste = typeof media === "string" ? [media] : [...media];
    if (liste.length === 0 || liste.some((m) => typeof m !== "string" || m.trim() === "")) {
      throw new MaEingabeFehler("Keine gültigen Medien zum Abspielen angegeben.");
    }
    await this.pruefeMedien(liste);
    await this.k.anfrager.sende(MA_BEFEHLE.abspielen, {
      queue_id: queueId,
      media: liste.length === 1 ? liste[0] : liste,
      option: "replace",
      shuffle: false,
    });
    await this.autoplayAus(queueId);
  }

  /**
   * Medien-Schutz (R15c): URIs der eigenen Instanz sind erlaubt. `library://…`-URIs werden per
   * item_by_uri über provider_mappings geprüft. Fremde Instanzen und unbekannte Formate werden
   * abgewiesen. Diese Prüfung läuft, bevor irgendetwas gesendet wird.
   */
  private async pruefeMedien(liste: readonly string[]): Promise<void> {
    const instanz = this.k.kind.providerInstance;
    const verweigert = () =>
      new MaZugriffsFehler(`Zugriff verweigert: Dieses Medium gehört nicht zur Quelle von ${this.k.kind.name}.`);
    const bibliothek: string[] = [];
    for (const uri of liste) {
      if (uriGehoertZurInstanz(uri, instanz)) continue;
      if (zerlegeMaUri(uri)?.quelle === "library") bibliothek.push(uri);
      else throw verweigert();
    }
    for (const uri of bibliothek) {
      const element = await this.k.anfrager.sende<MaMedienElement | null>(MA_BEFEHLE.elementPerUri, { uri });
      if (!element || !elementGehoertZurInstanz(element, instanz)) throw verweigert();
    }
  }

  /**
   * Autoplay aus (O1): MA 2.10.x → player_queues/dont_stop_the_music; ab Schema 101 →
   * player_queues/autoplay. Unbekanntes Schema → 2.10-Befehl.
   */
  async autoplayAus(queueId: string): Promise<void> {
    this.k.pruefeQueue(queueId);
    if (autoplayBefehl(this.k.anfrager.status().serverInfo?.schemaVersion) === MA_BEFEHLE.autoplayNeu) {
      await this.k.anfrager.sende(MA_BEFEHLE.autoplayNeu, { queue_id: queueId, autoplay_enabled: false });
    } else {
      await this.k.anfrager.sende(MA_BEFEHLE.autoplay210, { queue_id: queueId, dont_stop_the_music_enabled: false });
    }
  }

  async playPause(queueId: string): Promise<void> {
    this.k.pruefeQueue(queueId);
    await this.k.anfrager.sende(MA_BEFEHLE.playPause, { queue_id: queueId });
  }

  async weiter(queueId: string): Promise<void> {
    this.k.pruefeQueue(queueId);
    await this.k.anfrager.sende(MA_BEFEHLE.weiter, { queue_id: queueId });
  }

  async zurueck(queueId: string): Promise<void> {
    this.k.pruefeQueue(queueId);
    await this.k.anfrager.sende(MA_BEFEHLE.zurueck, { queue_id: queueId });
  }

  async stopp(queueId: string): Promise<void> {
    this.k.pruefeQueue(queueId);
    await this.k.anfrager.sende(MA_BEFEHLE.stopp, { queue_id: queueId });
  }

  async springen(queueId: string, sekunden: number): Promise<void> {
    this.k.pruefeQueue(queueId);
    if (!Number.isInteger(sekunden) || sekunden < 0) {
      throw new MaEingabeFehler("Ungültige Position: erwartet wird eine ganze Zahl ≥ 0 (Sekunden).");
    }
    await this.k.anfrager.sende(MA_BEFEHLE.springen, { queue_id: queueId, position: sekunden });
  }
}

/** Fassade pro Kind. */
export class KindClient {
  readonly kind: KindDaten;
  readonly suche: KindSuche;
  readonly bibliothek: KindBibliothek;
  readonly wiedergabe: KindWiedergabe;
  readonly anfrager: MaAnfrager;

  constructor(anfrager: MaAnfrager, kind: KindDaten) {
    this.anfrager = anfrager;
    this.kind = kind;
    const kontext = new KindKontext(anfrager, kind);
    this.suche = new KindSuche(kontext);
    this.bibliothek = new KindBibliothek(kontext);
    this.wiedergabe = new KindWiedergabe(kontext);
  }
}
