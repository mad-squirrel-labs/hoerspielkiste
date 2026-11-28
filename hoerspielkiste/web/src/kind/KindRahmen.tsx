import type { ReactNode } from "react";
import type { KindId } from "../../../src/shared/api-typen";
import { AnsichtsTitel, SymbolKnopf } from "../gemeinsam/komponenten";
import { useApp } from "../gemeinsam/kontext";
import { JetztLaeuftLeiste } from "../jetztlaeuft/JetztLaeuftLeiste";

/** Gemeinsamer Rahmen aller Kinderansichten: Kopfzeile, Inhalt, fixierte Jetzt-läuft-Leiste. */
export function KindRahmen({
  kind,
  titel,
  zurueck,
  zusatz,
  children,
}: {
  kind: KindId;
  titel: string;
  zurueck?: { label: string; onClick: () => void };
  zusatz?: ReactNode;
  children: ReactNode;
}) {
  const { navigiere } = useApp();
  return (
    <div className="seite seite--kind">
      <header className="kopf">
        {zurueck ? (
          <SymbolKnopf symbol="zurueck" label={zurueck.label} onClick={zurueck.onClick} />
        ) : (
          <SymbolKnopf symbol="zurueck" label="Zum Startbildschirm" onClick={() => navigiere({ seite: "start" })} />
        )}
        <AnsichtsTitel>{titel}</AnsichtsTitel>
        <span className="kopf__luecke" />
        {zusatz}
        <SymbolKnopf symbol="schloss" label="Elternbereich öffnen" onClick={() => navigiere({ seite: "eltern" })} />
      </header>
      <main className="kind-inhalt">{children}</main>
      <JetztLaeuftLeiste kind={kind} />
    </div>
  );
}
