import { useCallback, useState } from "react";
import type { FolgenAntwort, FolgenReihenfolge, MedienUri, OeffentlichesKind } from "../../../src/shared/api-typen";
import { useDaten } from "../gemeinsam/api/useDaten";
import { Cover, ZustandsFlaeche } from "../gemeinsam/komponenten";
import { useApp } from "../gemeinsam/kontext";
import { Symbol } from "../gemeinsam/symbole";
import { KindRahmen } from "../kind/KindRahmen";
import { datumText, folgenLabel, SORTIER_TEXTE, sortiereFolgen, titelNenntNummer } from "./logik";

const MODI: FolgenReihenfolge[] = ["neueste", "aelteste"];

function istLeer(a: FolgenAntwort): boolean {
  return !Array.isArray(a.folgen) || a.folgen.length === 0;
}

export function Folgenliste({ kind, uri }: { kind: OeffentlichesKind; uri: MedienUri }) {
  const { api, navigiere, live } = useApp();
  const [reihenfolge, setReihenfolge] = useState<FolgenReihenfolge>("neueste");
  const laden = useCallback(
    () =>
      api("folgen", { kind: kind.id, anfrage: { uri, reihenfolge: "neueste" } }).catch((e: unknown) => {
        live.meldeFehler(e);
        throw e;
      }),
    [api, kind.id, uri, live.meldeFehler],
  );
  const { zustand, neuLaden } = useDaten(laden, istLeer, `folgen-${kind.id}-${uri}`);
  const reihe = zustand.art === "daten" ? zustand.daten.reihe : null;

  const abspielen = (folgenUri: MedienUri) => {
    api("abspielen", { kind: kind.id, anfrage: { uri: folgenUri } }).catch(live.meldeFehler);
  };

  return (
    <KindRahmen
      kind={kind.id}
      titel={reihe?.titel ?? "Folgen"}
      untertitel={kind.name}
      zurueck={{ label: "Zurück zu meinen Hörspielen", onClick: () => navigiere({ seite: "kind", kind: kind.id, ansicht: "bibliothek" }) }}
    >
      {zustand.art === "laden" && <ZustandsFlaeche art="laden" />}
      {zustand.art === "fehler" && <ZustandsFlaeche art="fehler" onWiederholen={neuLaden} />}
      {zustand.art === "leer" && <ZustandsFlaeche art="leer" leerHilfe="Zu dieser Reihe gibt es noch keine Folgen." />}
      {zustand.art === "daten" && (
        <>
          <div className="folgen-kopf">
            {reihe && <Cover url={reihe.bildUrl} titel={reihe.titel} className="cover folgen-kopf__cover" />}
            <div className="umschalter" role="group" aria-label="Sortierung">
              {MODI.map((m) => (
                <button
                  key={m}
                  type="button"
                  className="ziel umschalter__knopf"
                  aria-pressed={reihenfolge === m}
                  onClick={() => setReihenfolge(m)}
                >
                  {SORTIER_TEXTE[m]}
                </button>
              ))}
            </div>
          </div>
          <ol className="folgen" aria-label="Folgen">
            {sortiereFolgen(zustand.daten.folgen, reihenfolge).map((f) => {
              const datum = datumText(f);
              return (
                <li key={f.uri} className={`folge${f.gehoert === true ? " folge--gehoert" : ""}`}>
                  <button type="button" className="ziel folge__ziel" aria-label={folgenLabel(f)} onClick={() => abspielen(f.uri)}>
                    <span className="karte__bild folge__bild">
                      <Cover url={f.bildUrl} titel={f.titel} className="cover folge__cover" />
                      {f.gehoert === true && (
                        <span className="badge-gehoert" aria-hidden="true">
                          <Symbol name="haken" groesse={18} />
                        </span>
                      )}
                      <span className="folge__play" aria-hidden="true">
                        <Symbol name="play" gefuellt />
                      </span>
                    </span>
                    <span className="folge__text">
                      <span className="folge__titel" title={f.titel}>
                        {typeof f.folgenNummer === "number" && !titelNenntNummer(f.titel, f.folgenNummer) && <span className="folge__nummer">{f.folgenNummer}</span>}
                        {f.titel}
                      </span>
                      {datum && <span className="folge__zusatz">{datum}</span>}
                      {f.gehoert === true && <span className="folge__zusatz folge__gehoert">Schon gehört</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </KindRahmen>
  );
}
