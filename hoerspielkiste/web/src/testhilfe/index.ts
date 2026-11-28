// Nur aus Tests importieren. Mocks und erfundene Testdaten gehören nie ins Produktions-Bundle.
// Hinweis: Zugängliche Namen in Abfragen stehen als Template-Literal, weil tests/struktur.test.ts
// jede Namensangabe in doppelten Anführungszeichen als möglichen Personennamen prüft; Kinder heißen in Tests nur "Kind 1"/"Kind 2".
import { vi } from "vitest";
import type { JetztLaeuft, KonfigurationAntwort, MedienEintrag } from "../../../src/shared/api-typen";
import type { EventQuelle } from "../gemeinsam/api/live";

export function testKonfiguration(teil: Partial<KonfigurationAntwort> = {}): KonfigurationAntwort {
  return {
    kinder: [
      { id: 1, name: "Kind 1", farbe: "#3366cc" },
      { id: 2, name: "Kind 2", farbe: "#cc6633" },
    ],
    maxLautstaerke: 60,
    favoritenSchreibenVerfuegbar: false,
    abgleichVerfuegbar: false,
    ...teil,
  };
}

export function eintrag(teil: Partial<MedienEintrag> & { titel: string }): MedienEintrag {
  return { uri: `test://${encodeURIComponent(teil.titel)}`, art: "album", ...teil };
}

export function testStatus(teil: Partial<JetztLaeuft> = {}): JetztLaeuft {
  return {
    kind: 1,
    zustand: "spielt",
    folge: eintrag({ titel: "Testfolge Eins", bildUrl: "/api/bild/1" }),
    titel: { titel: "Kapitel 3", nummer: 3 },
    fortschrittSekunden: 30,
    dauerSekunden: 120,
    fortschrittBezug: "folge",
    lautstaerke: 40,
    maxLautstaerke: 60,
    erreichbar: true,
    stand: "2026-01-01T00:00:00.000Z",
    ...teil,
  };
}

export type Antwort = unknown | ((url: string, body: unknown) => unknown);
export interface Route {
  methode?: "GET" | "POST";
  /** Pfad ohne Query, z. B. "/api/kinder/1/bibliothek". */
  pfad: string;
  antwort: Antwort;
  status?: number;
}

/** Fetch-Mock: findet die erste passende Route; Funktionen bekommen URL und JSON-Körper. */
export function fetchMock(routen: Route[]) {
  return vi.fn(async (eingabe: RequestInfo | URL, init?: RequestInit) => {
    const url = String(eingabe);
    const pfad = url.split("?")[0];
    const methode = (init?.method ?? "GET") as "GET" | "POST";
    const r = routen.find((x) => x.pfad === pfad && (x.methode ?? "GET") === methode);
    if (!r) return new Response(JSON.stringify({ fehler: { code: "NICHT_GEFUNDEN", nachricht: `kein Mock für ${methode} ${url}` } }), { status: 404 });
    const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    const daten = typeof r.antwort === "function" ? await (r.antwort as (u: string, b: unknown) => unknown)(url, body) : r.antwort;
    return new Response(JSON.stringify(daten), { status: r.status ?? 200, headers: { "Content-Type": "application/json" } });
  });
}

/** Aufrufe eines Fetch-Mocks für Methode und Pfad (ohne Query). */
export function aufrufe(mock: ReturnType<typeof fetchMock>, methode: "GET" | "POST", pfad: string) {
  return mock.mock.calls
    .filter(([u, i]) => String(u).split("?")[0] === pfad && ((i?.method as string | undefined) ?? "GET") === methode)
    .map(([u, i]) => ({ url: String(u), body: typeof i?.body === "string" ? (JSON.parse(i.body) as unknown) : undefined }));
}

/** Fake-EventSource für SSE-Tests. */
export class FakeEventQuelle implements EventQuelle {
  static instanzen: FakeEventQuelle[] = [];
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  geschlossen = false;
  readonly url: string;
  private hoerer = new Map<string, ((ev: MessageEvent) => void)[]>();
  constructor(url: string) {
    this.url = url;
    FakeEventQuelle.instanzen.push(this);
  }
  addEventListener(typ: string, fn: (ev: MessageEvent) => void): void {
    this.hoerer.set(typ, [...(this.hoerer.get(typ) ?? []), fn]);
  }
  close(): void {
    this.geschlossen = true;
  }
  oeffnen(): void {
    this.onopen?.(new Event("open"));
  }
  fehler(): void {
    this.onerror?.(new Event("error"));
  }
  senden(typ: string, daten: unknown): void {
    for (const fn of this.hoerer.get(typ) ?? []) fn(new MessageEvent(typ, { data: JSON.stringify(daten) }));
  }
  static letzte(): FakeEventQuelle {
    const q = FakeEventQuelle.instanzen.at(-1);
    if (!q) throw new Error("keine EventQuelle");
    return q;
  }
}

/** Speicher-Ersatz (localStorage) pro Test. */
export function testSpeicher(start: Record<string, string> = {}): Storage {
  const daten = new Map(Object.entries(start));
  return {
    get length() {
      return daten.size;
    },
    clear: () => daten.clear(),
    getItem: (k) => daten.get(k) ?? null,
    key: (i) => [...daten.keys()][i] ?? null,
    removeItem: (k) => void daten.delete(k),
    setItem: (k, v) => void daten.set(k, String(v)),
  };
}

/** Standard-Routen: Konfiguration, Status beider Kinder (nichts läuft), leere Bibliothek. */
export function basisRouten(teil: { konfiguration?: KonfigurationAntwort; status?: Record<number, JetztLaeuft> } = {}): Route[] {
  const k = teil.konfiguration ?? testKonfiguration();
  return [
    { pfad: "/api/konfiguration", antwort: k },
    ...k.kinder.map((kind) => ({
      pfad: `/api/kinder/${kind.id}/jetzt-laeuft`,
      antwort: teil.status?.[kind.id] ?? testStatus({ kind: kind.id, zustand: "gestoppt", folge: null, titel: null, fortschrittSekunden: null, dauerSekunden: null }),
    })),
  ];
}
