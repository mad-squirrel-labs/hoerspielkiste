import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { aufrufe, basisRouten, eintrag, testKonfiguration, type Route } from "../testhilfe";
import { rendereApp } from "../testhilfe/app";

const HASH = "#/kind/1";
const daten = (zuletzt = [eintrag({ titel: "Zuletzt-Hörspiel" })], hoerspiele = [eintrag({ titel: "Hörspiel A" }), eintrag({ titel: "Reihe B", art: "reihe" })]): Route[] => [
  { pfad: "/api/kinder/1/bibliothek", antwort: { kind: 1, eintraege: hoerspiele } },
  { pfad: "/api/kinder/1/zuletzt", antwort: { kind: 1, eintraege: zuletzt } },
];

describe("Kinderbereich – Zustände", () => {
  it("Laden: Ladeindikator mit aria-label 'Wird geladen'", async () => {
    const routen: Route[] = [
      ...basisRouten(),
      { pfad: "/api/kinder/1/bibliothek", antwort: () => new Promise(() => undefined) },
      { pfad: "/api/kinder/1/zuletzt", antwort: { kind: 1, eintraege: [] } },
    ];
    rendereApp(routen, { hash: HASH });
    await screen.findByRole("heading", { level: 1, name: "Kind 1" });
    expect(screen.getByRole("img", { name: `Wird geladen` })).toBeInTheDocument();
    expect(screen.getByText("Einen Moment, die Hörspiele kommen gleich.")).toBeInTheDocument();
  });

  it("Leer: kindgerechter Hinweis ohne Fehlerdarstellung", async () => {
    rendereApp([...basisRouten(), ...daten([], [])], { hash: HASH });
    expect(await screen.findByText("Hier ist noch Platz für Hörspiele.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(document.querySelector(".zustand--fehler")).toBeNull();
  });

  it("Fehler: kindgerechter Text, Wiederholen löst erneuten Abruf aus, keine technischen Details", async () => {
    let anzahl = 0;
    const routen: Route[] = [
      ...basisRouten(),
      { pfad: "/api/kinder/1/bibliothek", status: 500, antwort: () => { anzahl++; return { fehler: { code: "INTERN", nachricht: "Stacktrace xyz" } }; } },
      { pfad: "/api/kinder/1/zuletzt", antwort: { kind: 1, eintraege: [] } },
    ];
    rendereApp(routen, { hash: HASH });
    const alarm = await screen.findByRole("alert");
    expect(alarm).toHaveTextContent("Der Lautsprecher antwortet gerade nicht.");
    expect(alarm).toHaveTextContent("Versuch es bitte noch einmal.");
    expect(document.body).not.toHaveTextContent("Stacktrace");
    expect(anzahl).toBe(1);
    await userEvent.click(within(alarm).getByRole("button", { name: `Wiederholen` }));
    await waitFor(() => expect(anzahl).toBe(2));
  });

  it("Daten: 'Zuletzt gehört' steht über 'Meine Hörspiele' mit Cover-Titeln", async () => {
    rendereApp([...basisRouten(), ...daten()], { hash: HASH });
    const zuletzt = await screen.findByRole("heading", { level: 2, name: `Zuletzt gehört` });
    const meine = screen.getByRole("heading", { level: 2, name: `Meine Hörspiele` });
    expect(zuletzt.compareDocumentPosition(meine) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("button", { name: `Zuletzt-Hörspiel, abspielen` })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Hörspiel A, abspielen` })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Reihe B, Folgen ansehen` })).toHaveTextContent("Folgen ansehen");
  });

  it("Tipp auf Album spielt es ab; Interpret öffnet die Folgenliste", async () => {
    const routen: Route[] = [
      ...basisRouten(),
      ...daten(),
      { methode: "POST", pfad: "/api/kinder/1/abspielen", antwort: { kind: 1, gestartet: true } },
      { pfad: "/api/kinder/1/folgen", antwort: () => new Promise(() => undefined) },
    ];
    const { holen } = rendereApp(routen, { hash: HASH });
    await userEvent.click(await screen.findByRole("button", { name: `Hörspiel A, abspielen` }));
    await waitFor(() => expect(aufrufe(holen, "POST", "/api/kinder/1/abspielen")[0]?.body).toEqual({ uri: eintrag({ titel: "Hörspiel A" }).uri }));
    await userEvent.click(screen.getByRole("button", { name: `Reihe B, Folgen ansehen` }));
    expect(window.location.hash).toMatch(/^#\/kind\/1\/folgen\//);
  });

  it("Zurück-Knopf führt zum Startbildschirm", async () => {
    rendereApp([...basisRouten(), ...daten()], { hash: HASH });
    await userEvent.click(await screen.findByRole("button", { name: `Zum Startbildschirm` }));
    expect(await screen.findByRole("button", { name: `Bereich öffnen: Kind 1` })).toBeInTheDocument();
  });
});

describe("Herz", () => {
  it("erscheint, wenn Favoriten-Schreiben verfügbar ist, und sendet den Favoriten", async () => {
    const routen: Route[] = [
      ...basisRouten({ konfiguration: testKonfiguration({ favoritenSchreibenVerfuegbar: true }) }),
      ...daten([], [eintrag({ titel: "Hörspiel A" })]),
      { methode: "POST", pfad: "/api/kinder/1/favorit", antwort: (_u: string, b: unknown) => ({ kind: 1, ...(b as object) }) },
    ];
    const { holen } = rendereApp(routen, { hash: HASH });
    const herz = await screen.findByRole("button", { name: `Zu Favoriten hinzufügen` });
    await userEvent.click(herz);
    expect(await screen.findByRole("button", { name: `Aus Favoriten entfernen` })).toHaveAttribute("aria-pressed", "true");
    expect(aufrufe(holen, "POST", "/api/kinder/1/favorit")[0]?.body).toEqual({ uri: eintrag({ titel: "Hörspiel A" }).uri, favorit: true });
  });

  it("fehlt vollständig im DOM, wenn nicht verfügbar", async () => {
    rendereApp([...basisRouten(), ...daten()], { hash: HASH });
    await screen.findByRole("button", { name: `Hörspiel A, abspielen` });
    expect(screen.queryByRole("button", { name: /Favorit/ })).not.toBeInTheDocument();
    expect(document.querySelector(".herz")).toBeNull();
  });
});

describe("Verbindungshinweis", () => {
  it("erscheint, wenn der Server MA als nicht erreichbar meldet; Bedienelemente bleiben, keine Details", async () => {
    const routen: Route[] = [
      { pfad: "/api/konfiguration", antwort: testKonfiguration() },
      { pfad: "/api/kinder/1/jetzt-laeuft", status: 503, antwort: { fehler: { code: "MA_NICHT_ERREICHBAR", nachricht: "ECONNREFUSED 1234" } } },
      { pfad: "/api/kinder/2/jetzt-laeuft", status: 503, antwort: { fehler: { code: "MA_NICHT_ERREICHBAR", nachricht: "ECONNREFUSED 1234" } } },
      ...daten(),
    ];
    rendereApp(routen, { hash: HASH });
    expect(await screen.findByText("Verbindung zum Lautsprecher wird wiederhergestellt.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: `Jetzt läuft` })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Lautstärke erhöhen` })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("ECONNREFUSED");
  });
});
