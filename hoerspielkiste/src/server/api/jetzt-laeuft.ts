/**
 * Reine Logik für "Jetzt läuft": Zustand, Fortschritt über die ganze Folge (falls aus MA ableitbar)
 * oder über den Titel (mit Kennzeichnung). Alle Werte stammen aus MA – nichts wird simuliert.
 */
import type { JetztLaeuft, KindId, MedienEintrag, WiedergabeZustand } from "../../shared/api-typen.ts";
import type { MaPlayer, MaQueue, MaQueueElement } from "../ma/typen.ts";
import type { MaElementErweitert } from "./medien.ts";

export interface FortschrittEingabe {
  /** Vergangene Zeit im aktuellen Titel (Sekunden) laut MA. */
  vergangen: number | null;
  /** Index des aktuellen Elements in der Queue. */
  aktuellerIndex: number | null;
  /** Dauer des aktuellen Titels (Sekunden). */
  titelDauer: number | null;
  /** Alle Queue-Elemente (Dauer + Album-URI), falls bekannt. */
  elemente: readonly { dauer: number | null | undefined; albumUri: string | null | undefined }[] | null;
}

export interface Fortschritt {
  bezug: "folge" | "titel";
  fortschrittSekunden: number | null;
  dauerSekunden: number | null;
  /** Summe der Dauer vor dem aktuellen Titel (nur bei bezug "folge", sonst 0). */
  versatzSekunden: number;
}

function zahl(wert: unknown): number | null {
  return typeof wert === "number" && Number.isFinite(wert) && wert >= 0 ? wert : null;
}

/**
 * Folge-Fortschritt nur, wenn die Queue genau eine Folge enthält (alle Elemente gleiche Album-URI),
 * alle Dauern bekannt sind und die Queue-Position gültig ist. Sonst Titel-Fortschritt.
 */
export function berechneFortschritt(e: FortschrittEingabe): Fortschritt {
  const vergangen = zahl(e.vergangen);
  const liste = e.elemente;
  const index = e.aktuellerIndex;
  if (liste && liste.length > 0 && typeof index === "number" && Number.isInteger(index) && index >= 0 && index < liste.length) {
    const albumUri = liste[0]?.albumUri;
    const einheitlich = typeof albumUri === "string" && albumUri !== "" && liste.every((x) => x.albumUri === albumUri);
    const dauern = liste.map((x) => zahl(x.dauer));
    if (einheitlich && dauern.every((d) => d !== null && d > 0)) {
      const d = dauern as number[];
      const versatz = d.slice(0, index).reduce((s, x) => s + x, 0);
      const gesamt = d.reduce((s, x) => s + x, 0);
      return {
        bezug: "folge",
        fortschrittSekunden: vergangen === null ? null : Math.min(gesamt, versatz + vergangen),
        dauerSekunden: gesamt,
        versatzSekunden: versatz,
      };
    }
  }
  return { bezug: "titel", fortschrittSekunden: vergangen, dauerSekunden: zahl(e.titelDauer), versatzSekunden: 0 };
}

/** Wiedergabezustand aus Queue- bzw. Player-Zustand. */
export function zustandAus(queueState: string | undefined, playerState: string | undefined): WiedergabeZustand {
  const s = (queueState ?? playerState ?? "").toLowerCase();
  if (s === "playing") return "spielt";
  if (s === "paused") return "pausiert";
  if (s === "idle" || s === "stopped" || s === "off") return "gestoppt";
  return "unbekannt";
}

export interface JetztLaeuftEingabe {
  kind: KindId;
  player: MaPlayer | null;
  queue: MaQueue | null;
  elemente: readonly MaQueueElement[] | null;
  maxLautstaerke: number;
  jetzt: number;
  /** Wandelt ein MA-Element in einen MedienEintrag (Bild-URL über Proxy). */
  eintrag: (e: MaElementErweitert) => MedienEintrag;
}

/** Baut den Vertragstyp JetztLaeuft und liefert zusätzlich den Fortschritts-Versatz für SSE. */
export function baueJetztLaeuft(e: JetztLaeuftEingabe): { daten: JetztLaeuft; fortschritt: Fortschritt } {
  const aktuell = e.queue?.current_item ?? null;
  const medium = (aktuell?.media_item ?? null) as MaElementErweitert | null;
  let folge: MedienEintrag | null = null;
  if (medium) {
    const album = medium.album;
    if (medium.media_type === "track" && album && typeof album.uri === "string") {
      folge = e.eintrag({
        ...album,
        item_id: album.item_id ?? "",
        provider: "",
        uri: album.uri,
        media_type: "album",
        artists: medium.artists,
        image: album.image ?? medium.image ?? null,
        metadata: album.image ? null : medium.metadata,
      } as MaElementErweitert);
    } else {
      folge = e.eintrag(medium);
    }
  }
  const titelName = aktuell?.name ?? medium?.name;
  const titel = titelName
    ? { titel: titelName, ...(typeof medium?.track_number === "number" ? { nummer: medium.track_number } : {}) }
    : null;
  const fortschritt = berechneFortschritt({
    vergangen: e.queue?.elapsed_time ?? null,
    aktuellerIndex: e.queue?.current_index ?? null,
    titelDauer: aktuell?.duration ?? medium?.duration ?? null,
    elemente: e.elemente?.map((x) => ({ dauer: x.duration, albumUri: x.media_item?.album?.uri ?? null })) ?? null,
  });
  const lautstaerke = typeof e.player?.volume_level === "number" ? e.player.volume_level : null;
  return {
    daten: {
      kind: e.kind,
      zustand: zustandAus(e.queue?.state, e.player?.playback_state ?? e.player?.state),
      folge,
      titel,
      fortschrittSekunden: fortschritt.fortschrittSekunden,
      dauerSekunden: fortschritt.dauerSekunden,
      fortschrittBezug: fortschritt.bezug,
      lautstaerke,
      maxLautstaerke: e.maxLautstaerke,
      erreichbar: e.player !== null && e.player.available !== false,
      stand: new Date(e.jetzt).toISOString(),
    },
    fortschritt,
  };
}

/** Lautstärke-Begrenzung: Zahl (oder Zahl als Text) → ganzzahlig 0..max; sonst null (→ 400). */
export function begrenzeLautstaerke(wert: unknown, max: number): { wert: number; begrenzt: boolean } | null {
  const n = typeof wert === "number" ? wert : typeof wert === "string" && wert.trim() !== "" ? Number(wert) : Number.NaN;
  if (!Number.isFinite(n)) return null;
  const obergrenze = Math.max(0, Math.min(100, Math.floor(max)));
  const gerundet = Math.round(n);
  const ziel = Math.min(obergrenze, Math.max(0, gerundet));
  return { wert: ziel, begrenzt: ziel !== gerundet };
}
