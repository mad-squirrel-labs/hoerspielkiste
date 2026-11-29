import { useCallback } from "react";
import type { OeffentlichesKind } from "../../../src/shared/api-typen";
import { useDaten } from "../gemeinsam/api/useDaten";
import { ZustandsFlaeche } from "../gemeinsam/komponenten";
import { useApp } from "../gemeinsam/kontext";
import { Symbol } from "../gemeinsam/symbole";
import { Suche } from "../suche/Suche";
import { CoverKarte, CoverRaster } from "./CoverKarte";
import { KindRahmen } from "./KindRahmen";
import { bibliothekDaten, istBibliothekLeer } from "./logik";

function Bibliothek({ kind }: { kind: OeffentlichesKind }) {
  const { api, live } = useApp();
  const laden = useCallback(async () => {
    try {
      const [b, z] = await Promise.all([api("bibliothek", { kind: kind.id }), api("zuletzt", { kind: kind.id })]);
      return bibliothekDaten(b, z);
    } catch (e) {
      live.meldeFehler(e);
      throw e;
    }
  }, [api, kind.id, live.meldeFehler]);
  const { zustand, neuLaden } = useDaten(laden, istBibliothekLeer, `bibliothek-${kind.id}`);

  if (zustand.art === "laden") return <ZustandsFlaeche art="laden" />;
  if (zustand.art === "fehler") return <ZustandsFlaeche art="fehler" onWiederholen={neuLaden} />;
  if (zustand.art === "leer") return <ZustandsFlaeche art="leer" leerHilfe="Frag einen Erwachsenen, ob ihr neue Hörspiele aussucht." />;
  const { zuletzt, hoerspiele } = zustand.daten;
  return (
    <>
      {zuletzt.length > 0 && (
        <section className="sektion" aria-labelledby="zuletzt-titel">
          <h2 id="zuletzt-titel" className="sektionstitel">
            Zuletzt gehört
          </h2>
          <ul className="streifen" aria-label="Zuletzt gehört" tabIndex={0}>
            {zuletzt.map((e) => (
              <CoverKarte key={e.uri} kind={kind.id} eintrag={e} />
            ))}
          </ul>
        </section>
      )}
      <section className="sektion" aria-labelledby="hoerspiele-titel">
        <h2 id="hoerspiele-titel" className="sektionstitel">
          Meine Hörspiele
        </h2>
        {hoerspiele.length > 0 ? (
          <CoverRaster kind={kind.id} eintraege={hoerspiele} label="Meine Hörspiele" />
        ) : (
          <ZustandsFlaeche art="leer" leerHilfe="Frag einen Erwachsenen, ob ihr neue Hörspiele aussucht." />
        )}
      </section>
    </>
  );
}

export function Kinderbereich({ kind, ansicht }: { kind: OeffentlichesKind; ansicht: "bibliothek" | "suche" }) {
  const { navigiere } = useApp();
  const suche = ansicht === "suche";
  return (
    <KindRahmen
      kind={kind.id}
      titel={kind.name}
      untertitel={suche ? "Suchen" : "Meine Hörspiele"}
      zusatz={
        <button
          type="button"
          className="ziel knopf knopf--sekundaer"
          onClick={() => navigiere({ seite: "kind", kind: kind.id, ansicht: suche ? "bibliothek" : "suche" })}
        >
          <Symbol name={suche ? "buch" : "lupe"} />
          <span>{suche ? "Meine Hörspiele" : "Suchen"}</span>
        </button>
      }
    >
      {suche ? <Suche kind={kind.id} /> : <Bibliothek kind={kind} />}
    </KindRahmen>
  );
}
