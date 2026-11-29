import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { aufrufe, basisRouten, testKonfiguration, testSpeicher, testStatus } from "../testhilfe";
import { rendereApp } from "../testhilfe/app";
import { GERAETESTART_SCHLUESSEL } from "./logik";

const bibliothek = (kind: number) => [
  { pfad: `/api/kinder/${kind}/bibliothek`, antwort: { kind, eintraege: [] } },
  { pfad: `/api/kinder/${kind}/zuletzt`, antwort: { kind, eintraege: [] } },
];

describe("Startbildschirm", () => {
  it("zeigt genau zwei Kacheln mit Name und Farbe aus der Konfiguration", async () => {
    rendereApp(basisRouten());
    const k1 = await screen.findByRole("button", { name: `Bereich öffnen: Kind 1` });
    const k2 = screen.getByRole("button", { name: `Bereich öffnen: Kind 2` });
    expect(screen.getAllByRole("button", { name: /^Bereich öffnen:/ })).toHaveLength(2);
    expect(k1.closest("li")?.style.getPropertyValue("--kachel-farbe")).toBe("#3366cc");
    expect(k2.closest("li")?.style.getPropertyValue("--kachel-farbe")).toBe("#cc6633");
    expect(k1).toHaveTextContent("K");
    // Nichts läuft → kein Play/Pause-Knopf (O4).
    expect(screen.queryByRole("button", { name: /Wiedergabe/ })).not.toBeInTheDocument();
  });

  it("zeigt das Foto des Kindes statt der Initiale, wenn eines gesetzt ist", async () => {
    const konfiguration = testKonfiguration({
      kinder: [
        { id: 1, name: "Kind 1", farbe: "#3366cc", fotoUrl: "/api/kinder/1/foto?v=5" },
        { id: 2, name: "Kind 2", farbe: "#cc6633" },
      ],
    });
    const { container } = rendereApp(basisRouten({ konfiguration }));
    const k1 = await screen.findByRole("button", { name: `Bereich öffnen: Kind 1` });
    expect(k1.querySelector("img.kachel__foto")?.getAttribute("src")).toBe("/api/kinder/1/foto?v=5");
    expect(k1.querySelector(".kachel__initiale")).toBeNull();
    const k2 = screen.getByRole("button", { name: `Bereich öffnen: Kind 2` });
    expect(k2.querySelector(".kachel__initiale")).toHaveTextContent("K");
    expect(container.querySelectorAll("img.kachel__foto")).toHaveLength(1);
  });

  it("verwirft fremde Foto-Adressen aus der Konfiguration", async () => {
    const konfiguration = testKonfiguration({
      kinder: [
        { id: 1, name: "Kind 1", farbe: "#3366cc", fotoUrl: "https://fremd.example/bild.jpg" },
        { id: 2, name: "Kind 2", farbe: "#cc6633" },
      ],
    });
    const { container } = rendereApp(basisRouten({ konfiguration }));
    await screen.findByRole("button", { name: `Bereich öffnen: Kind 1` });
    expect(container.querySelector("img.kachel__foto")).toBeNull();
  });

  it("Play nach Pause: Knopf zeigt „einen Moment“ und schickt bei schnellem zweiten Druck nichts erneut", async () => {
    const routen = [
      ...basisRouten({ status: { 1: testStatus({ zustand: "pausiert" }) } }),
      { methode: "POST" as const, pfad: "/api/kinder/1/steuerung", antwort: { kind: 1, aktion: "play_pause", ausgefuehrt: true } },
    ];
    const { holen } = rendereApp(routen);
    const knopf = await screen.findByRole("button", { name: `Wiedergabe starten: Kind 1` });
    await userEvent.click(knopf);
    const wartend = await screen.findByRole("button", { name: /Wiedergabe starten: Kind 1 – einen Moment/ });
    expect(wartend).toBeDisabled();
    expect(wartend).toHaveAttribute("aria-busy", "true");
    await userEvent.click(wartend);
    expect(aufrufe(holen, "POST", "/api/kinder/1/steuerung")).toHaveLength(1);
  });

  it("Klick auf die Kachel öffnet den Bereich des Kindes", async () => {
    rendereApp([...basisRouten(), ...bibliothek(2)]);
    await userEvent.click(await screen.findByRole("button", { name: `Bereich öffnen: Kind 2` }));
    expect(await screen.findByRole("heading", { level: 1, name: "Kind 2" })).toBeInTheDocument();
    expect(window.location.hash).toBe("#/kind/2");
  });

  it("Play/Pause der Kachel ruft nur die Steuerung auf und navigiert nicht", async () => {
    const routen = [
      ...basisRouten({ status: { 1: testStatus() } }),
      { methode: "POST" as const, pfad: "/api/kinder/1/steuerung", antwort: { kind: 1, aktion: "play_pause", ausgefuehrt: true } },
    ];
    const { holen } = rendereApp(routen);
    const knopf = await screen.findByRole("button", { name: `Wiedergabe pausieren: Kind 1` });
    expect(screen.getByRole("img", { name: `Cover: Testfolge Eins` })).toBeInTheDocument();
    await userEvent.click(knopf);
    await waitFor(() => expect(aufrufe(holen, "POST", "/api/kinder/1/steuerung")).toEqual([{ url: "/api/kinder/1/steuerung", body: { aktion: "play_pause" } }]));
    expect(screen.getByRole("heading", { level: 1, name: `Hörspielkiste` })).toBeInTheDocument();
  });

  it("Tastatur: Tab erreicht die Kachel, Enter öffnet den Bereich", async () => {
    rendereApp([...basisRouten(), ...bibliothek(1)]);
    const kachel = await screen.findByRole("button", { name: `Bereich öffnen: Kind 1` });
    const user = userEvent.setup();
    for (let i = 0; i < 5 && document.activeElement !== kachel; i++) await user.tab();
    expect(kachel).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { level: 1, name: "Kind 1" })).toBeInTheDocument();
  });
});

describe("Gerätestart", () => {
  it("öffnet direkt den gespeicherten Bereich von Kind 2", async () => {
    rendereApp([...basisRouten(), ...bibliothek(2)], { speicher: testSpeicher({ [GERAETESTART_SCHLUESSEL]: "2" }) });
    expect(await screen.findByRole("heading", { level: 1, name: "Kind 2" })).toBeInTheDocument();
  });

  it("unbekannter Wert führt zum Startbildschirm", async () => {
    rendereApp(basisRouten(), { speicher: testSpeicher({ [GERAETESTART_SCHLUESSEL]: "9" }) });
    expect(await screen.findByRole("button", { name: `Bereich öffnen: Kind 1` })).toBeInTheDocument();
    // Der Hash wird im ersten Effekt angeglichen – auf langsamen CI-Rechnern ggf. nach dem ersten Render.
    await waitFor(() => expect(window.location.hash).toBe("#/start"));
  });

  it("Änderung im Elternbereich schreibt localStorage und greift beim nächsten Start", async () => {
    const routen = [
      ...basisRouten(),
      ...bibliothek(1),
      { pfad: "/api/eltern/sitzung", antwort: { pinErforderlich: false, angemeldet: false } },
      { pfad: "/api/eltern/status", antwort: { app: { version: "1" }, ma: { verbunden: true, serverVersion: "2", schemaVersion: 1, schemaWarnung: false }, player: [], abgleichVerfuegbar: false, tokenAblauf: [] } },
      { pfad: "/api/eltern/diagnose", antwort: { stand: "x", pruefungen: [] } },
    ];
    const speicher = testSpeicher();
    const erst = rendereApp(routen, { speicher, hash: "#/eltern" });
    await userEvent.click(await screen.findByRole("radio", { name: "Kind 1" }));
    expect(speicher.getItem(GERAETESTART_SCHLUESSEL)).toBe("1");
    expect(screen.getByRole("radio", { name: "Kind 1" })).toBeChecked();
    erst.unmount();
    rendereApp(routen, { speicher });
    expect(await screen.findByRole("heading", { level: 1, name: "Kind 1" })).toBeInTheDocument();
  });

  it("gespeicherter Gerätestart greift auch beim Neuladen mit stehengebliebenem Hash", async () => {
    const speicher = testSpeicher({ [GERAETESTART_SCHLUESSEL]: "2" });
    for (const hash of ["#/eltern", "#/start", "#/kind/1"]) {
      const r = rendereApp([...basisRouten(), ...bibliothek(2)], { speicher, hash });
      expect(await screen.findByRole("heading", { level: 1, name: "Kind 2" })).toBeInTheDocument();
      expect(screen.queryByRole("heading", { level: 1, name: `Elternbereich` })).not.toBeInTheDocument();
      r.unmount();
    }
  });

  it("Konfiguration ohne Kinder zeigt Leerzustand", async () => {
    rendereApp(basisRouten({ konfiguration: testKonfiguration({ kinder: [] }) }));
    expect(await screen.findByText("Hier ist noch Platz für Kinder.")).toBeInTheDocument();
  });
});
