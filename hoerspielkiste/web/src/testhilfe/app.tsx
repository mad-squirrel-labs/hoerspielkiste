// Nur aus Tests importieren.
import { render } from "@testing-library/react";
import { App } from "../App";
import { FakeEventQuelle, fetchMock, testSpeicher, type Route } from "./index";

export function rendereApp(routen: Route[], optionen: { speicher?: Storage; hash?: string } = {}) {
  window.history.replaceState(null, "", `/${optionen.hash ?? ""}`);
  FakeEventQuelle.instanzen = [];
  const holen = fetchMock(routen);
  const speicher = optionen.speicher ?? testSpeicher();
  const ergebnis = render(<App holen={holen} EventQuelle={FakeEventQuelle} speicher={speicher} />);
  return { ...ergebnis, holen, speicher };
}
