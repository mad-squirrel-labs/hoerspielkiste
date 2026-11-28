import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { aufrufe, basisRouten, eintrag, FakeEventQuelle, testStatus, type Route } from "../testhilfe";
import { rendereApp } from "../testhilfe/app";

const HASH = "#/kind/1";
function routen(status = testStatus()): Route[] {
  return [
    ...basisRouten({ status: { 1: status } }),
    { pfad: "/api/kinder/1/bibliothek", antwort: { kind: 1, eintraege: [eintrag({ titel: "X" })] } },
    { pfad: "/api/kinder/1/zuletzt", antwort: { kind: 1, eintraege: [] } },
    { methode: "POST", pfad: "/api/kinder/1/steuerung", antwort: (_u: string, b: unknown) => ({ kind: 1, ...(b as object), ausgefuehrt: true }) },
    { methode: "POST", pfad: "/api/kinder/1/lautstaerke", antwort: (_u: string, b: unknown) => ({ kind: 1, lautstaerke: (b as { lautstaerke: number }).lautstaerke, maxLautstaerke: 60, begrenzt: false }) },
  ];
}
const leiste = () => screen.getByRole("region", { name: `Jetzt läuft` });

afterEach(() => {
  vi.useRealTimers();
});

describe("Jetzt-läuft-Leiste", () => {
  it("zeigt Cover, Titel, Kapitel, Fortschritt und alle Bedienelemente", async () => {
    const { holen } = rendereApp(routen(), { hash: HASH });
    await screen.findByText("Testfolge Eins", { selector: ".leiste__titel" });
    const l = within(leiste());
    expect(l.getByRole("img", { name: `Cover: Testfolge Eins` })).toBeInTheDocument();
    expect(l.getByText("Kapitel 3", { exact: false })).toBeInTheDocument();
    const balken = l.getByRole("progressbar", { name: `Fortschritt Folge` });
    expect(balken).toHaveAttribute("aria-valuenow");
    expect(balken).toHaveAttribute("aria-valuemax", "120");
    for (const name of ["Wiedergabe pausieren", "Vorheriger Titel", "Nächster Titel", "Lautstärke verringern", "Lautstärke erhöhen"]) {
      await waitFor(() => expect(l.getByRole("button", { name })).toBeEnabled());
    }
    expect(l.getByRole("slider", { name: `Lautstärke` })).toHaveAttribute("max", "60");
    await userEvent.click(l.getByRole("button", { name: `Nächster Titel` }));
    await waitFor(() => expect(aufrufe(holen, "POST", "/api/kinder/1/steuerung")[0]?.body).toEqual({ aktion: "weiter" }));
  });

  it("ohne Wiedergabe: ruhiger Leerzustand, Transport deaktiviert, keine Fehlermeldung", async () => {
    rendereApp(routen(testStatus({ zustand: "gestoppt", folge: null, titel: null })), { hash: HASH });
    expect(await screen.findByText("Gerade läuft nichts.")).toBeInTheDocument();
    const l = within(leiste());
    expect(l.getByRole("button", { name: `Wiedergabe starten` })).toBeDisabled();
    expect(l.getByRole("button", { name: `Vorheriger Titel` })).toBeDisabled();
    expect(l.getByRole("button", { name: `Nächster Titel` })).toBeDisabled();
    expect(l.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(l.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("Lautstärkebegrenzung", () => {
  it("bei 58 und zweimal '+' wird höchstens 60 gesendet, danach ist '+' deaktiviert", async () => {
    const { holen } = rendereApp(routen(testStatus({ lautstaerke: 58 })), { hash: HASH });
    const plus = await screen.findByRole("button", { name: `Lautstärke erhöhen` });
    await waitFor(() => expect(screen.getByRole("slider", { name: `Lautstärke` })).toHaveValue("58"));
    await userEvent.click(plus);
    await userEvent.click(plus);
    await waitFor(() => expect(plus).toBeDisabled());
    const werte = aufrufe(holen, "POST", "/api/kinder/1/lautstaerke").map((a) => (a.body as { lautstaerke: number }).lautstaerke);
    expect(werte).toEqual([60]);
    expect(screen.getByRole("slider", { name: `Lautstärke` })).toHaveValue("60");
  });

  it("bei 0 ist '-' deaktiviert; manipulierte Reglerwerte werden nie über dem Maximum gesendet", async () => {
    const { holen } = rendereApp(routen(testStatus({ lautstaerke: 0 })), { hash: HASH });
    const minus = await screen.findByRole("button", { name: `Lautstärke verringern` });
    await waitFor(() => expect(minus).toBeDisabled());
    const regler = screen.getByRole("slider", { name: `Lautstärke` });
    regler.setAttribute("max", "100");
    fireEvent.change(regler, { target: { value: "95" } });
    await waitFor(() => expect(aufrufe(holen, "POST", "/api/kinder/1/lautstaerke").length).toBe(1));
    for (const a of aufrufe(holen, "POST", "/api/kinder/1/lautstaerke")) {
      expect((a.body as { lautstaerke: number }).lautstaerke).toBeLessThanOrEqual(60);
    }
  });
});

describe("Live-Status per SSE", () => {
  it("ein Ereignis aktualisiert den Titel ohne erneuten Fetch", async () => {
    const { holen } = rendereApp(routen(), { hash: HASH });
    await screen.findByText("Testfolge Eins", { selector: ".leiste__titel" });
    const vorher = aufrufe(holen, "GET", "/api/kinder/1/jetzt-laeuft").length;
    act(() => {
      FakeEventQuelle.letzte().oeffnen();
      FakeEventQuelle.letzte().senden("jetzt_laeuft", { kind: 1, daten: testStatus({ folge: eintrag({ titel: "Live-Folge" }) }) });
    });
    expect(await screen.findByText("Live-Folge", { selector: ".leiste__titel" })).toBeInTheDocument();
    expect(aufrufe(holen, "GET", "/api/kinder/1/jetzt-laeuft").length).toBe(vorher);
  });

  it("zeigt den Verbindungshinweis bei getrennter SSE bis zur Wiederverbindung (Backoff)", async () => {
    rendereApp(routen(testStatus({ zustand: "pausiert" })), { hash: HASH });
    await screen.findByText("Testfolge Eins", { selector: ".leiste__titel" });
    vi.useFakeTimers();
    act(() => FakeEventQuelle.letzte().fehler());
    expect(screen.getByText("Verbindung zum Lautsprecher wird wiederhergestellt.")).toBeInTheDocument();
    expect(FakeEventQuelle.instanzen).toHaveLength(1);
    act(() => vi.advanceTimersByTime(1000));
    expect(FakeEventQuelle.instanzen).toHaveLength(2);
    act(() => FakeEventQuelle.letzte().fehler());
    act(() => vi.advanceTimersByTime(1999));
    expect(FakeEventQuelle.instanzen).toHaveLength(2);
    act(() => vi.advanceTimersByTime(1));
    expect(FakeEventQuelle.instanzen).toHaveLength(3);
    expect(screen.getByText("Verbindung zum Lautsprecher wird wiederhergestellt.")).toBeInTheDocument();
    act(() => FakeEventQuelle.letzte().oeffnen());
    expect(screen.queryByText("Verbindung zum Lautsprecher wird wiederhergestellt.")).not.toBeInTheDocument();
  });

  it("visibilitychange auf 'visible' lädt den Status neu", async () => {
    const { holen } = rendereApp(routen(), { hash: HASH });
    await screen.findByText("Testfolge Eins", { selector: ".leiste__titel" });
    const vorher = aufrufe(holen, "GET", "/api/kinder/1/jetzt-laeuft").length;
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(aufrufe(holen, "GET", "/api/kinder/1/jetzt-laeuft").length).toBe(vorher + 1));
  });
});
