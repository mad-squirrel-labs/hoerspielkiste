import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { aufrufe, basisRouten, eintrag, type Route } from "../testhilfe";
import { rendereApp } from "../testhilfe/app";

const REIHE = "test://reihe";
const HASH = `#/kind/1/folgen/${encodeURIComponent(REIHE)}`;
const folgen = [
  eintrag({ titel: "Drei", folgenNummer: 3, uri: "test://f3" }),
  eintrag({ titel: "Zwölf", folgenNummer: 12, uri: "test://f12", gehoert: true }),
  eintrag({ titel: "Eins", folgenNummer: 1, uri: "test://f1" }),
];
const routen: Route[] = [
  ...basisRouten(),
  { pfad: "/api/kinder/1/folgen", antwort: { kind: 1, reihe: eintrag({ titel: "Testreihe", art: "reihe", uri: REIHE }), reihenfolge: "neueste", folgen } },
  { methode: "POST", pfad: "/api/kinder/1/abspielen", antwort: { kind: 1, gestartet: true } },
];

const reihenfolge = () =>
  screen
    .getAllByRole("button", { name: /^Folge \d+/ })
    .map((b) => Number(/^Folge (\d+)/.exec(b.getAttribute("aria-label") ?? "")?.[1]));

describe("Folgenliste", () => {
  it("zeigt standardmäßig 12, 3, 1 und nach dem Umschalten 1, 3, 12", async () => {
    const { holen } = rendereApp(routen, { hash: HASH });
    expect(await screen.findByRole("heading", { level: 1, name: `Testreihe` })).toBeInTheDocument();
    expect(aufrufe(holen, "GET", "/api/kinder/1/folgen")[0]?.url).toContain(`uri=${encodeURIComponent(REIHE)}`);
    expect(reihenfolge()).toEqual([12, 3, 1]);
    const neueste = screen.getByRole("button", { name: `Neueste zuerst` });
    const aelteste = screen.getByRole("button", { name: `Älteste zuerst` });
    expect(neueste).toHaveAttribute("aria-pressed", "true");
    expect(aelteste).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(aelteste);
    expect(reihenfolge()).toEqual([1, 3, 12]);
    expect(aelteste).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(neueste);
    expect(reihenfolge()).toEqual([12, 3, 1]);
  });

  it("markiert gehörte Folgen sichtbar und im aria-label", async () => {
    rendereApp(routen, { hash: HASH });
    const gehoert = await screen.findByRole("button", { name: `Folge 12, Zwölf, schon gehört, abspielen` });
    expect(gehoert).toHaveTextContent("Schon gehört");
    expect(screen.getByRole("button", { name: `Folge 3, Drei, abspielen` })).not.toHaveTextContent("Schon gehört");
  });

  it("Tipp auf eine Folge spielt genau deren Medien-URI ab", async () => {
    const { holen } = rendereApp(routen, { hash: HASH });
    await userEvent.click(await screen.findByRole("button", { name: /^Folge 3,/ }));
    await waitFor(() => expect(aufrufe(holen, "POST", "/api/kinder/1/abspielen")).toEqual([{ url: "/api/kinder/1/abspielen", body: { uri: "test://f3" } }]));
  });

  it("leere Reihe zeigt den Leerzustand", async () => {
    rendereApp(
      [...basisRouten(), { pfad: "/api/kinder/1/folgen", antwort: { kind: 1, reihe: eintrag({ titel: "Leer", art: "reihe" }), reihenfolge: "neueste", folgen: [] } }],
      { hash: HASH },
    );
    expect(await screen.findByText("Zu dieser Reihe gibt es noch keine Folgen.")).toBeInTheDocument();
  });
});
