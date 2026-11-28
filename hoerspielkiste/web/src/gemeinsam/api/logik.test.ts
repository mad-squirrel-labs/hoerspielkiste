import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeEventQuelle, fetchMock } from "../../testhilfe";
import { ApiFehler, backoffMs, baueUrl, erstelleApi, istMaNichtErreichbar, kindText, KIND_TEXTE, technischerText } from "./logik";
import { LiveVerbindung, parseEreignis } from "./live";

describe("API-Client", () => {
  it("baut nur relative /api-Pfade", () => {
    expect(baueUrl("bibliothek", 2)).toBe("/api/kinder/2/bibliothek");
    expect(baueUrl("suche", 1, { q: "a b" })).toBe("/api/kinder/1/suche?q=a+b");
    expect(() => baueUrl("bibliothek")).toThrow();
  });

  it("mappt Fehlerantworten auf kindgerechte und technische Texte", async () => {
    const holen = fetchMock([{ pfad: "/api/kinder/1/bibliothek", status: 503, antwort: { fehler: { code: "MA_NICHT_ERREICHBAR", nachricht: "MA weg", detail: "ECONNREFUSED" } } }]);
    const api = erstelleApi(holen);
    const fehler = await api("bibliothek", { kind: 1 }).catch((e: unknown) => e);
    expect(fehler).toBeInstanceOf(ApiFehler);
    expect(istMaNichtErreichbar(fehler)).toBe(true);
    expect(kindText(fehler)).toBe(KIND_TEXTE.fehlerTitel);
    expect(technischerText(fehler)).toBe("MA_NICHT_ERREICHBAR (HTTP 503): MA weg – ECONNREFUSED");
  });

  it("Netzwerkfehler und kaputtes JSON werden zu ApiFehler", async () => {
    const api = erstelleApi(vi.fn(async () => { throw new TypeError("offline"); }));
    await expect(api("konfiguration")).rejects.toMatchObject({ code: "NETZWERK" });
    const api2 = erstelleApi(vi.fn(async () => new Response("<html>", { status: 200 })));
    await expect(api2("konfiguration")).rejects.toMatchObject({ code: "UNERWARTET" });
  });

  it("sendet POST mit JSON-Körper", async () => {
    const holen = fetchMock([{ methode: "POST", pfad: "/api/kinder/1/abspielen", antwort: { kind: 1, gestartet: true } }]);
    await erstelleApi(holen)("abspielen", { kind: 1, anfrage: { uri: "x://1" } });
    expect(holen.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ uri: "x://1" }));
  });
});

describe("SSE mit Backoff", () => {
  afterEach(() => {
    vi.useRealTimers();
    FakeEventQuelle.instanzen = [];
  });

  it("Backoff-Folge 1, 2, 5, 10, 30 s, danach höchstens 30 s", () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(backoffMs)).toEqual([1000, 2000, 5000, 10000, 30000, 30000, 30000]);
  });

  it("verbindet nach onerror mit steigendem Backoff neu und meldet getrennt erst nach Fehler", () => {
    vi.useFakeTimers();
    const verbunden: boolean[] = [];
    const v = new LiveVerbindung(FakeEventQuelle, { ereignis: () => undefined, verbunden: (x) => verbunden.push(x) });
    v.starten();
    expect(FakeEventQuelle.instanzen).toHaveLength(1);
    expect(FakeEventQuelle.letzte().url).toBe("/api/ereignisse");
    FakeEventQuelle.letzte().fehler();
    expect(verbunden).toEqual([false]);
    vi.advanceTimersByTime(999);
    expect(FakeEventQuelle.instanzen).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeEventQuelle.instanzen).toHaveLength(2);
    FakeEventQuelle.letzte().fehler();
    vi.advanceTimersByTime(1999);
    expect(FakeEventQuelle.instanzen).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeEventQuelle.instanzen).toHaveLength(3);
    FakeEventQuelle.letzte().oeffnen();
    expect(verbunden).toEqual([false, false, true]);
    v.beenden();
    expect(FakeEventQuelle.letzte().geschlossen).toBe(true);
  });

  it("verwirft unbekannte Ereignistypen und kaputte Daten", () => {
    expect(parseEreignis("unbekannt", "{}")).toBeNull();
    expect(parseEreignis("fortschritt", "kein json")).toBeNull();
    expect(parseEreignis("herzschlag", JSON.stringify({ stand: "x" }))).toEqual({ typ: "herzschlag", stand: "x" });
  });
});
