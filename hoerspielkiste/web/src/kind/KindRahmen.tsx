import type { ReactNode } from "react";
import type { KindId } from "../../../src/shared/api-typen";
import { SymbolKnopf } from "../gemeinsam/komponenten";
import { useApp } from "../gemeinsam/kontext";
import { Seitenkopf } from "../gemeinsam/Seitenkopf";
import { JetztLaeuftLeiste } from "../jetztlaeuft/JetztLaeuftLeiste";

/** Gemeinsamer Rahmen aller Kinderansichten: Kopfzeile, Inhalt, fixierte Jetzt-läuft-Leiste. */
export function KindRahmen({
  kind,
  titel,
  untertitel,
  zurueck,
  zusatz,
  children,
}: {
  kind: KindId;
  titel: string;
  untertitel?: string;
  zurueck?: { label: string; onClick: () => void };
  zusatz?: ReactNode;
  children: ReactNode;
}) {
  const { navigiere, konfiguration } = useApp();
  const fotoUrl = konfiguration.kinder.find((k) => k.id === kind)?.fotoUrl;
  return (
    <div className="seite seite--kind">
      <Seitenkopf
        titel={titel}
        untertitel={untertitel}
        fotoUrl={fotoUrl}
        zurueck={
          zurueck ? (
            <SymbolKnopf symbol="zurueck" label={zurueck.label} onClick={zurueck.onClick} />
          ) : (
            <SymbolKnopf symbol="zurueck" label="Zum Startbildschirm" onClick={() => navigiere({ seite: "start" })} />
          )
        }
        aktionen={
          <>
            {zusatz}
            <SymbolKnopf symbol="schloss" label="Elternbereich öffnen" onClick={() => navigiere({ seite: "eltern" })} />
          </>
        }
      />
      <main className="kind-inhalt">{children}</main>
      <JetztLaeuftLeiste kind={kind} />
    </div>
  );
}
