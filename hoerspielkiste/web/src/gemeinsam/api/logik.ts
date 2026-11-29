import {
  ENDPUNKTE,
  type EndpunktName,
  type EndpunktTypen,
  type FehlerAntwort,
  type FehlerCode,
  type KindId,
} from "../../../../src/shared/api-typen";

/** Kindgerechte Texte. Technische Details erscheinen nie im Kinderbereich. */
export const KIND_TEXTE = {
  fehlerTitel: "Der Lautsprecher antwortet gerade nicht.",
  fehlerHilfe: "Versuch es bitte noch einmal.",
  laden: "Einen Moment, die Hörspiele kommen gleich.",
  leerTitel: "Hier ist noch Platz für Hörspiele.",
  verbindung: "Verbindung zum Lautsprecher wird wiederhergestellt.",
} as const;

/** Fehler eines API-Aufrufs: kindgerechter Text getrennt vom technischen Detail. */
export class ApiFehler extends Error {
  readonly code: FehlerCode | "NETZWERK" | "UNERWARTET";
  readonly status: number;
  /** Text vom Server bzw. feste Beschreibung – nur für den Elternbereich. */
  readonly technisch: string;

  constructor(code: ApiFehler["code"], status: number, technisch: string) {
    super(technisch);
    this.name = "ApiFehler";
    this.code = code;
    this.status = status;
    this.technisch = technisch;
  }
}

export function istObjekt(wert: unknown): wert is Record<string, unknown> {
  return typeof wert === "object" && wert !== null && !Array.isArray(wert);
}

export function istFehlerAntwort(wert: unknown): wert is FehlerAntwort {
  return istObjekt(wert) && istObjekt(wert.fehler) && typeof wert.fehler.code === "string" && typeof wert.fehler.nachricht === "string";
}

/** Wandelt einen beliebigen Fehler in ein ApiFehler-Objekt. */
export function alsApiFehler(fehler: unknown): ApiFehler {
  if (fehler instanceof ApiFehler) return fehler;
  return new ApiFehler("UNERWARTET", 0, "Unerwarteter Fehler in der Oberfläche");
}

/** Text für den Kinderbereich – immer derselbe ruhige Hinweis, nie technische Details. */
export function kindText(_fehler: unknown): string {
  return KIND_TEXTE.fehlerTitel;
}

/** Technische Zeile für den Elternbereich, genau so, wie der Server sie liefert (plus Code/Status). */
export function technischerText(fehler: unknown): string {
  const f = alsApiFehler(fehler);
  return `${f.code}${f.status ? ` (HTTP ${f.status})` : ""}: ${f.technisch}`;
}

/** true, wenn der Fehler bedeutet, dass Music Assistant nicht erreichbar ist. */
export function istMaNichtErreichbar(fehler: unknown): boolean {
  return fehler instanceof ApiFehler && fehler.code === "MA_NICHT_ERREICHBAR";
}

/** Setzt ":kind" im Vertragspfad ein und hängt Query-Parameter an. Nur relative /api-Pfade. */
export function baueUrl(name: EndpunktName, kind?: KindId, query?: Record<string, string>): string {
  let pfad: string = ENDPUNKTE[name].pfad;
  if (pfad.includes(":kind")) {
    if (kind === undefined || !Number.isInteger(kind) || kind < 0) throw new Error("Kind fehlt");
    pfad = pfad.replace(":kind", String(kind));
  }
  if (query && Object.keys(query).length > 0) pfad += `?${new URLSearchParams(query).toString()}`;
  return pfad;
}

export interface Aufruf<N extends EndpunktName> {
  kind?: KindId;
  /** Bei GET Query-Parameter, bei POST JSON-Körper. */
  anfrage?: EndpunktTypen[N]["anfrage"];
}

export type ApiAufruf = <N extends EndpunktName>(name: N, aufruf?: Aufruf<N>) => Promise<EndpunktTypen[N]["antwort"]>;

/** Typisierter Fetch-Client. `holen` wird in Tests ersetzt; in der App ist es das globale fetch. */
export function erstelleApi(holen: typeof fetch): ApiAufruf {
  return async (name, aufruf = {}) => {
    const { methode } = ENDPUNKTE[name];
    const headers: Record<string, string> = { Accept: "application/json" };
    let url: string;
    // Die Eltern-Sitzung liegt im HttpOnly-Cookie; der Browser sendet es bei gleicher Herkunft mit.
    const init: RequestInit = { method: methode, headers, credentials: "same-origin" };
    if (methode === "GET") {
      url = baueUrl(name, aufruf.kind, aufruf.anfrage as Record<string, string> | undefined);
    } else {
      url = baueUrl(name, aufruf.kind);
      const roh = aufruf.anfrage as unknown;
      if (istObjekt(roh) && roh.daten instanceof Blob) {
        // Binärkörper (Foto-Upload): Bilddaten direkt, Typ aus dem Blob.
        headers["Content-Type"] = roh.daten.type || "application/octet-stream";
        init.body = roh.daten;
      } else {
        headers["Content-Type"] = "application/json";
        init.body = JSON.stringify(aufruf.anfrage ?? {});
      }
    }
    let antwort: Response;
    try {
      antwort = await holen(url, init);
    } catch {
      throw new ApiFehler("NETZWERK", 0, "Server der Hörspielkiste nicht erreichbar");
    }
    let daten: unknown;
    try {
      daten = await antwort.json();
    } catch {
      throw new ApiFehler("UNERWARTET", antwort.status, "Antwort des Servers ist kein JSON");
    }
    if (!antwort.ok || istFehlerAntwort(daten)) {
      if (istFehlerAntwort(daten)) {
        const { code, nachricht, detail } = daten.fehler;
        throw new ApiFehler(code, antwort.status, detail ? `${nachricht} – ${detail}` : nachricht);
      }
      throw new ApiFehler("UNERWARTET", antwort.status, "Unerwartete Fehlerantwort des Servers");
    }
    if (!istObjekt(daten)) throw new ApiFehler("UNERWARTET", antwort.status, "Unerwartete Antwort des Servers");
    return daten as EndpunktTypen[typeof name]["antwort"];
  };
}

// ---------------------------------------------------------------------------
// Live-Verbindung: Backoff
// ---------------------------------------------------------------------------

/** Wartezeiten bis zur Wiederverbindung in ms; danach bleibt es beim letzten Wert (max. 30 s). */
export const BACKOFF_MS = [1000, 2000, 5000, 10000, 30000] as const;

export function backoffMs(versuch: number): number {
  const i = Math.max(0, Math.min(Math.floor(versuch), BACKOFF_MS.length - 1));
  return BACKOFF_MS[i]!;
}
