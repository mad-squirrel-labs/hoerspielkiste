import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { aufrufe, basisRouten, eintrag, type Route } from "../testhilfe";
import { rendereApp } from "../testhilfe/app";
import { SUCHE_DEBOUNCE_MS } from "./logik";

const HASH = "#/kind/2/suche";
const routen: Route[] = [
  ...basisRouten(),
  {
    pfad: "/api/kinder/2/suche",
    antwort: { kind: 2, alben: [eintrag({ titel: "Album Hase" })], reihen: [], titel: [eintrag({ titel: "Titel Hase", art: "titel" })] },
  },
];

afterEach(() => {
  vi.useRealTimers();
  delete (window as unknown as Record<string, unknown>).SpeechRecognition;
  delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
});

async function bereit() {
  const feld = await screen.findByLabelText("Hörspiele suchen");
  vi.useFakeTimers();
  return feld;
}

describe("Suche", () => {
  it("vor der Eingabe: ruhiger Hinweis, keine Anfrage", async () => {
    const { holen } = rendereApp(routen, { hash: HASH });
    await screen.findByLabelText("Hörspiele suchen");
    expect(screen.getByText("Such nach deinem Hörspiel.")).toBeInTheDocument();
    expect(aufrufe(holen, "GET", "/api/kinder/2/suche")).toHaveLength(0);
  });

  it("Eingabe löst nach dem Debounce genau einen Aufruf aus; Gruppen in fester Reihenfolge, leere fehlen", async () => {
    const { holen } = rendereApp(routen, { hash: HASH });
    const feld = await bereit();
    fireEvent.change(feld, { target: { value: "Ha" } });
    act(() => vi.advanceTimersByTime(100));
    fireEvent.change(feld, { target: { value: "Hase" } });
    act(() => vi.advanceTimersByTime(SUCHE_DEBOUNCE_MS - 1));
    expect(aufrufe(holen, "GET", "/api/kinder/2/suche")).toHaveLength(0);
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    vi.useRealTimers();
    expect(aufrufe(holen, "GET", "/api/kinder/2/suche")).toEqual([{ url: "/api/kinder/2/suche?q=Hase", body: undefined }]);
    await screen.findByRole("heading", { name: `Hörspiele und Alben` });
    const ueberschriften = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(ueberschriften).toEqual(["Hörspiele und Alben", "Titel"]);
    expect(screen.queryByRole("heading", { name: `Reihen und Interpreten` })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Eingabe löschen` })).toBeInTheDocument();
  });

  it("leere Eingabe (nur Leerzeichen) löst keinen Aufruf aus", async () => {
    const { holen } = rendereApp(routen, { hash: HASH });
    const feld = await bereit();
    fireEvent.change(feld, { target: { value: "   " } });
    act(() => vi.advanceTimersByTime(SUCHE_DEBOUNCE_MS * 3));
    expect(aufrufe(holen, "GET", "/api/kinder/2/suche")).toHaveLength(0);
  });

  it("ohne SpeechRecognition gibt es keinen Mikrofon-Knopf", async () => {
    rendereApp(routen, { hash: HASH });
    await screen.findByLabelText("Hörspiele suchen");
    expect(screen.queryByRole("button", { name: /Spracheingabe/ })).not.toBeInTheDocument();
  });

  it("mit SpeechRecognition erscheint der Mikrofon-Knopf und nutzt de-DE", async () => {
    const instanzen: { lang: string; start: () => void }[] = [];
    class FakeErkennung {
      lang = "";
      interimResults = true;
      maxAlternatives = 3;
      onresult = null;
      onend = null;
      onerror = null;
      start = vi.fn();
      stop = vi.fn();
      constructor() {
        instanzen.push(this);
      }
    }
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition = FakeErkennung;
    rendereApp(routen, { hash: HASH });
    const mikro = await screen.findByRole("button", { name: `Suche per Spracheingabe starten` });
    fireEvent.click(mikro);
    expect(instanzen[0]?.lang).toBe("de-DE");
    expect(instanzen[0]?.start).toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: `Spracheingabe beenden` })).toBeInTheDocument();
    expect(screen.getByText("Spracheingabe läuft")).toBeInTheDocument();
  });
});
