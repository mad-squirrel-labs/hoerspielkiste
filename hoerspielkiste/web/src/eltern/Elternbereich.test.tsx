import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DiagnoseAntwort, ElternStatusAntwort, KonfigurationAntwort } from "../../../src/shared/api-typen";
import { aufrufe, basisRouten, testKonfiguration, type Route } from "../testhilfe";
import { rendereApp } from "../testhilfe/app";

const HASH = "#/eltern";
const TAG = 86400000;
function elternStatus(teil: Partial<ElternStatusAntwort> = {}): ElternStatusAntwort {
  return {
    app: { version: "0.1.0" },
    ma: { verbunden: true, serverVersion: "2.5.0", schemaVersion: 28, schemaWarnung: false },
    player: [
      { kind: 1, name: "Kind 1", erreichbar: true },
      { kind: 2, name: "Kind 2", erreichbar: false },
    ],
    abgleichVerfuegbar: false,
    tokenAblauf: [{ kind: 1, ablauf: new Date(Date.now() + 40 * TAG).toISOString(), warnung: false }],
    ablaufHinweise: [],
    favoritenSchreibenVerfuegbar: false,
    ...teil,
  };
}
const diagnose: DiagnoseAntwort = {
  stand: "2026-01-01T00:00:00Z",
  pruefungen: [
    { befehl: "players/all", kind: 1, ok: true },
    { befehl: "music/favorites/add_item", kind: 2, ok: false, detail: "nicht erlaubt" },
  ],
};
/**
 * Sitzungsmodus (Inhaberentscheidung 2/3): "angemeldet" = PIN gesetzt und gültiges Sitzungs-Cookie,
 * "pin" = PIN gesetzt, noch nicht angemeldet, "ohne-pin" = keine admin_pin (alles offen, mit Warnung).
 */
function routen(
  o: { pin?: boolean; ohnePin?: boolean; konfiguration?: KonfigurationAntwort; status?: ElternStatusAntwort; gueltigBis?: () => string } = {},
): Route[] {
  const gueltigBis = o.gueltigBis ?? (() => new Date(Date.now() + 15 * 60_000).toISOString());
  const sitzung = () =>
    o.ohnePin
      ? { pinErforderlich: false, angemeldet: false }
      : o.pin
        ? { pinErforderlich: true, angemeldet: false }
        : { pinErforderlich: true, angemeldet: true, gueltigBis: gueltigBis() };
  return [
    ...basisRouten({ konfiguration: o.konfiguration ?? testKonfiguration() }),
    { pfad: "/api/eltern/sitzung", antwort: sitzung },
    {
      methode: "POST",
      pfad: "/api/eltern/anmelden",
      antwort: (_u: string, b: unknown) => {
        if ((b as { pin: string }).pin !== "2468") throw new Error("abgelehnt");
        return { pinErforderlich: true, angemeldet: true, gueltigBis: gueltigBis() };
      },
    },
    { pfad: "/api/eltern/status", antwort: o.status ?? elternStatus() },
    { pfad: "/api/eltern/diagnose", antwort: diagnose },
    { methode: "POST", pfad: "/api/eltern/not-stopp", antwort: { ergebnisse: [{ kind: 1, gestoppt: true }, { kind: 2, gestoppt: true }] } },
    { methode: "POST", pfad: "/api/eltern/abgleich", antwort: { gestartet: true } },
  ];
}

afterEach(() => {
  vi.useRealTimers();
});

async function diagnoseStarten() {
  await userEvent.click(await screen.findByRole("button", { name: `Diagnose starten` }));
  return screen.findByRole("table");
}

async function pinEingeben(pin: string, nutzer: ReturnType<typeof userEvent.setup> = userEvent.setup()) {
  for (const z of pin) await nutzer.click(await screen.findByRole("button", { name: `Ziffer ${z}` }));
  await nutzer.click(screen.getByRole("button", { name: `Bestätigen` }));
}

describe("Elternbereich mit PIN", () => {
  it("ist ohne korrekte PIN gesperrt; falsche PIN zeigt Fehler und löscht die Eingabe", async () => {
    const r = routen({ pin: true }).map((x) =>
      x.pfad === "/api/eltern/anmelden" ? { ...x, status: 401, antwort: { fehler: { code: "PIN_FALSCH", nachricht: "falsch" } } } : x,
    );
    const { holen } = rendereApp(r, { hash: HASH });
    expect(await screen.findByText("Bitte gib die PIN ein.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: `Beide Lautsprecher stoppen` })).not.toBeInTheDocument();
    const feld = screen.getByLabelText("PIN");
    expect(feld).toHaveAttribute("type", "password");
    await pinEingeben("1111");
    expect(await screen.findByText("Die PIN stimmt nicht. Versuch es noch einmal.")).toBeInTheDocument();
    expect(feld).toHaveValue("");
    expect(feld).toHaveFocus();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(aufrufe(holen, "GET", "/api/eltern/status")).toHaveLength(0);
    expect(window.localStorage.length).toBe(0);
  });

  it("nach korrekter PIN: Diagnose-Tabelle, Not-Stopp; Sitzung nur per Cookie", async () => {
    const { holen, speicher } = rendereApp(routen({ pin: true }), { hash: HASH });
    await pinEingeben("2468");
    const tabelle = await diagnoseStarten();
    expect(within(tabelle).getByRole("columnheader", { name: `Befehl` })).toBeInTheDocument();
    expect(within(tabelle).getByRole("columnheader", { name: `Status` })).toBeInTheDocument();
    const zeilen = within(tabelle).getAllByRole("row").slice(1);
    expect(zeilen[0]).toHaveTextContent("players/all");
    expect(zeilen[0]).toHaveTextContent("OK");
    expect(zeilen[1]).toHaveTextContent("Fehler");
    // Technisches Fehlerdetail ist standardmäßig eingeklappt und erst nach Aufklappen sichtbar.
    const detail = within(zeilen[1]!).getByText("nicht erlaubt");
    expect(detail).not.toBeVisible();
    const umschalter = within(zeilen[1]!).getByText("Technische Details zu music/favorites/add_item");
    expect(umschalter.tagName).toBe("SUMMARY");
    const details = umschalter.closest("details")!;
    expect(details).not.toHaveAttribute("open");
    // Übersicht bleibt ohne Aufklappen sichtbar, Zeilen ohne Detail haben kein details-Element.
    expect(zeilen[0]!.querySelector("details")).toBeNull();
    await userEvent.click(umschalter);
    expect(details).toHaveAttribute("open");
    expect(detail).toBeVisible();
    await userEvent.click(umschalter);
    expect(details).not.toHaveAttribute("open");
    expect(detail).not.toBeVisible();
    // Tastatur: Summary ist per Tab erreichbar (nativer Fokus, kein tabindex=-1). Enter/Leertaste-Aktivierung
    // ist ein Browser-Verhalten von <summary>, das jsdom nicht nachbildet; dort wird es nicht geprüft.
    expect(umschalter).not.toHaveAttribute("tabindex", "-1");
    (document.activeElement as HTMLElement | null)?.blur();
    for (let i = 0; i < 40 && document.activeElement !== umschalter; i++) await userEvent.tab();
    expect(umschalter).toHaveFocus();
    expect(screen.getByRole("button", { name: `Beide Lautsprecher stoppen` })).toBeInTheDocument();
    const statusAufruf = holen.mock.calls.find(([u]) => String(u) === "/api/eltern/status");
    expect(statusAufruf?.[1]?.credentials).toBe("same-origin");
    expect(JSON.stringify(statusAufruf?.[1]?.headers)).not.toMatch(/zugang|sitzung/i);
    expect(speicher.length).toBe(0);
    expect(JSON.stringify(window.localStorage)).not.toContain("2468");
  });
});

describe("Elternbereich ohne gesetzte PIN", () => {
  it("ist ohne Anmeldung offen: Warnung plus Diagnose, Abgleich und Not-Stopp (Auftrag 4.3)", async () => {
    const { holen } = rendereApp(
      routen({ ohnePin: true, status: elternStatus({ sicherheitsHinweis: "Bitte PIN setzen: Test-Hinweis." }) }),
      { hash: HASH },
    );
    expect(await screen.findByText("Bitte PIN setzen: Test-Hinweis.")).toBeInTheDocument();
    expect(screen.getByText("Bitte PIN setzen")).toBeInTheDocument();
    expect(screen.queryByText("Bitte gib die PIN ein.")).not.toBeInTheDocument();
    const h2 = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(h2).toEqual(["Status", "Diagnose", "Gerätestart", "Fotos der Kinder", "Favoriten", "Not-Stopp", "Hinweise"]);
    expect(screen.getByRole("button", { name: `Beide Lautsprecher stoppen` })).toBeInTheDocument();
    await diagnoseStarten();
    expect(aufrufe(holen, "GET", "/api/eltern/diagnose")).toHaveLength(1);
  });
});

describe("Elternbereich mit gültiger Sitzung", () => {
  it("ist direkt offen und zeigt Abschnitte in fester Reihenfolge und Status als Text", async () => {
    rendereApp(routen(), { hash: HASH });
    await screen.findByText("2.5.0");
    const h2 = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(h2).toEqual(["Status", "Diagnose", "Gerätestart", "Fotos der Kinder", "Favoriten", "Not-Stopp", "Hinweise"]);
    expect(screen.getByText("Lautsprecher Kind 2").nextSibling).toHaveTextContent("Nicht erreichbar");
    expect(screen.getByText("2.5.0")).toBeInTheDocument();
    expect(screen.queryByText("Bitte gib die PIN ein.")).not.toBeInTheDocument();
  });

  it("Foto hochladen: sendet die Bilddaten als Körper und zeigt das neue Foto, Entfernen setzt zurück", async () => {
    const r = [
      { methode: "POST" as const, pfad: "/api/eltern/foto/1", antwort: { kind: 1, fotoUrl: "/api/kinder/1/foto?v=9" } },
      { methode: "POST" as const, pfad: "/api/eltern/foto/1/loeschen", antwort: { kind: 1 } },
      ...routen(),
    ];
    const { holen } = rendereApp(r, { hash: HASH });
    const eingabe = await screen.findByLabelText("Foto wählen für Kind 1");
    const datei = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "foto.jpg", { type: "image/jpeg" });
    await userEvent.upload(eingabe, datei);
    expect(await screen.findByRole("img", { name: /^Foto von Kind 1$/ })).toHaveAttribute("src", "/api/kinder/1/foto?v=9");
    expect(screen.getByText("Foto gespeichert.")).toBeInTheDocument();
    const aufruf = holen.mock.calls.find(([u, i]) => String(u) === "/api/eltern/foto/1" && i?.method === "POST");
    expect(aufruf?.[1]?.body).toBeInstanceOf(Blob);
    expect((aufruf?.[1]?.headers as Record<string, string>)["Content-Type"]).toBe("image/jpeg");

    await userEvent.click(screen.getByRole("button", { name: /^Foto entfernen$/ }));
    expect(await screen.findByText("Foto entfernt.")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /^Foto von Kind 1$/ })).not.toBeInTheDocument();
  });

  it("Abgleich nicht verfügbar: kein Knopf, stattdessen Grund", async () => {
    rendereApp(routen({ konfiguration: testKonfiguration({ abgleichVerfuegbar: false, abgleichHinweis: "Kein Admin-Token eingetragen." }) }), { hash: HASH });
    expect(await screen.findByText("Favoriten können gerade nicht abgeglichen werden.")).toBeInTheDocument();
    expect(screen.getByText("Kein Admin-Token eingetragen.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: `Favoriten jetzt abgleichen` })).not.toBeInTheDocument();
  });

  it("Abgleich verfügbar: Klick ruft den Endpunkt auf", async () => {
    const { holen } = rendereApp(routen({ konfiguration: testKonfiguration({ abgleichVerfuegbar: true }) }), { hash: HASH });
    await userEvent.click(await screen.findByRole("button", { name: `Favoriten jetzt abgleichen` }));
    await waitFor(() => expect(aufrufe(holen, "POST", "/api/eltern/abgleich")).toHaveLength(1));
    expect(await screen.findByText("Abgleich gestartet.")).toBeInTheDocument();
  });

  it("Abgleich ohne Admin-Token beim Server: Grund statt Fehler", async () => {
    const r = routen({ konfiguration: testKonfiguration({ abgleichVerfuegbar: true }) }).map((x) =>
      x.pfad === "/api/eltern/abgleich" ? { ...x, antwort: { gestartet: false, grund: "Kein Admin-Token (Test)." } } : x,
    );
    rendereApp(r, { hash: HASH });
    await userEvent.click(await screen.findByRole("button", { name: `Favoriten jetzt abgleichen` }));
    expect(await screen.findByText("Kein Admin-Token (Test).")).toBeInTheDocument();
  });

  it("Not-Stopp nur nach Bestätigung; Abbrechen bzw. Escape lösen nichts aus", async () => {
    const { holen } = rendereApp(routen(), { hash: HASH });
    const ausloeser = await screen.findByRole("button", { name: `Beide Lautsprecher stoppen` });
    await userEvent.click(ausloeser);
    const dialog = screen.getByRole("dialog", { name: `Beide Lautsprecher anhalten?` });
    expect(within(dialog).getByRole("button", { name: `Abbrechen` })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(ausloeser);
    await userEvent.click(screen.getByRole("button", { name: `Abbrechen` }));
    expect(aufrufe(holen, "POST", "/api/eltern/not-stopp")).toHaveLength(0);
    await userEvent.click(ausloeser);
    await userEvent.click(screen.getByRole("button", { name: `Jetzt anhalten` }));
    await waitFor(() => expect(aufrufe(holen, "POST", "/api/eltern/not-stopp")).toHaveLength(1));
    expect(await screen.findByText("Kind 1: Angehalten")).toBeInTheDocument();
  });

  it("Token-Warnung bei 20 Tagen sichtbar, bei 40 nicht", async () => {
    const erst = rendereApp(routen(), { hash: HASH });
    await screen.findByText("2.5.0");
    expect(screen.queryByText("Token läuft bald ab")).not.toBeInTheDocument();
    expect(screen.getByText("Keine Warnungen.")).toBeInTheDocument();
    erst.unmount();
    rendereApp(routen({ status: elternStatus({ tokenAblauf: [{ kind: 1, ablauf: new Date(Date.now() + 20 * TAG).toISOString(), warnung: false }] }) }), { hash: HASH });
    expect(await screen.findByText("Token läuft bald ab")).toBeInTheDocument();
    expect(screen.getByText(/Kind 1 läuft in 20 Tagen ab/)).toBeInTheDocument();
  });

  it("Schema außerhalb des Bereichs zeigt eine Warnung", async () => {
    rendereApp(routen({ status: elternStatus({ ma: { verbunden: true, serverVersion: "9", schemaVersion: 99, schemaWarnung: true } }) }), { hash: HASH });
    expect(await screen.findByText("Music-Assistant-Schema prüfen")).toBeInTheDocument();
  });

  it("technische Fehlerdetails erscheinen nur hier, eingeklappt", async () => {
    const r = routen().map((x) => (x.pfad === "/api/eltern/diagnose" ? { ...x, status: 502, antwort: { fehler: { code: "MA_NICHT_ERREICHBAR", nachricht: "Timeout nach 5000 ms" } } } : x));
    rendereApp(r, { hash: HASH });
    await userEvent.click(await screen.findByRole("button", { name: `Diagnose starten` }));
    expect(await screen.findByText("Technische Details anzeigen")).toBeInTheDocument();
    expect(await screen.findByText(/MA_NICHT_ERREICHBAR \(HTTP 502\): Timeout nach 5000 ms/)).toBeInTheDocument();
  });

  it("Diagnose startet erst nach ausdrücklicher Aktion und lässt sich wiederholen", async () => {
    const { holen } = rendereApp(routen(), { hash: HASH });
    await screen.findByText("2.5.0");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(aufrufe(holen, "GET", "/api/eltern/diagnose")).toHaveLength(0);
    await diagnoseStarten();
    expect(aufrufe(holen, "GET", "/api/eltern/diagnose")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: `Diagnose erneut starten` }));
    await waitFor(() => expect(aufrufe(holen, "GET", "/api/eltern/diagnose")).toHaveLength(2));
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });
});

describe("Elternbereich – Sitzungsablauf", () => {
  it("schließt bei Ablauf der TTL selbstständig, blendet Inhalte aus und meldet den Grund", async () => {
    const { holen } = rendereApp(routen({ pin: true, gueltigBis: () => new Date(Date.now() + 10 * 60_000).toISOString() }), { hash: HASH });
    expect(await screen.findByText("Bitte gib die PIN ein.")).toBeInTheDocument();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true });
    await pinEingeben("2468", userEvent.setup({ advanceTimers: vi.advanceTimersByTime }));
    await screen.findByText("2.5.0");
    expect(screen.getByRole("button", { name: `Beide Lautsprecher stoppen` })).toBeInTheDocument();
    const vorher = holen.mock.calls.length;
    act(() => vi.advanceTimersByTime(9 * 60_000));
    expect(screen.getByText("2.5.0")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByText("Der Elternbereich wurde aus Sicherheitsgründen geschlossen.")).toBeInTheDocument();
    expect(screen.getByText("Bitte gib die PIN ein.")).toBeInTheDocument();
    expect(screen.queryByText("2.5.0")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: `Beide Lautsprecher stoppen` })).not.toBeInTheDocument();
    expect(holen.mock.calls.length).toBe(vorher);
  });

  it("bestehende Sitzung: Ablaufzeit aus /api/eltern/sitzung; Prüfung auch beim Zurückkehren in den Vordergrund", async () => {
    let ablauf = 0;
    rendereApp(routen({ gueltigBis: () => new Date((ablauf = Date.now() + 120_000)).toISOString() }), { hash: HASH });
    await screen.findByText("2.5.0");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(ablauf + 1);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.getByText("Der Elternbereich wurde aus Sicherheitsgründen geschlossen.")).toBeInTheDocument();
    expect(screen.queryByText("2.5.0")).not.toBeInTheDocument();
  });

  it("401 PIN_ERFORDERLICH bei einer Aktion schließt ebenfalls mit Meldung", async () => {
    const r = routen().map((x) =>
      x.pfad === "/api/eltern/not-stopp" ? { ...x, status: 401, antwort: { fehler: { code: "PIN_ERFORDERLICH", nachricht: "PIN nötig" } } } : x,
    );
    rendereApp(r, { hash: HASH });
    await userEvent.click(await screen.findByRole("button", { name: `Beide Lautsprecher stoppen` }));
    await userEvent.click(screen.getByRole("button", { name: `Jetzt anhalten` }));
    expect(await screen.findByText("Der Elternbereich wurde aus Sicherheitsgründen geschlossen.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: `Beide Lautsprecher stoppen` })).not.toBeInTheDocument();
  });
});
