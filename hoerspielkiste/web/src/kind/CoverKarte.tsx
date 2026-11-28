import { useState } from "react";
import type { KindId, MedienEintrag } from "../../../src/shared/api-typen";
import { Cover } from "../gemeinsam/komponenten";
import { useApp } from "../gemeinsam/kontext";
import { Symbol } from "../gemeinsam/symbole";
import { favoritLabel, kartenAktion, kartenLabel } from "./logik";

/** Medienkarte: ein Bedienziel (abspielen bzw. Folgen ansehen) plus optional ein danebenliegendes Herz. */
export function CoverKarte({ kind, eintrag }: { kind: KindId; eintrag: MedienEintrag }) {
  const { api, konfiguration, navigiere, live } = useApp();
  const [favorit, setFavorit] = useState(eintrag.favorit === true);
  const aktion = kartenAktion(eintrag);

  const aktivieren = () => {
    if (aktion === "folgen") navigiere({ seite: "folgen", kind, uri: eintrag.uri });
    else api("abspielen", { kind, anfrage: { uri: eintrag.uri } }).catch(live.meldeFehler);
  };

  const herz = () => {
    api("favorit", { kind, anfrage: { uri: eintrag.uri, favorit: !favorit } }).then(
      (a) => setFavorit(a.favorit === true),
      live.meldeFehler,
    );
  };

  return (
    <li className="karte">
      <button type="button" className="ziel karte__ziel" aria-label={kartenLabel(eintrag)} onClick={aktivieren}>
        <span className="karte__bild">
          <Cover url={eintrag.bildUrl} titel={eintrag.titel} />
          {eintrag.gehoert === true && (
            <span className="badge-gehoert" aria-hidden="true">
              <Symbol name="haken" groesse={20} />
            </span>
          )}
        </span>
        <span className="karte__titel" title={eintrag.titel}>
          {eintrag.titel}
        </span>
        {aktion === "folgen" ? (
          <span className="karte__zusatz">
            Folgen ansehen <Symbol name="weiterPfeil" groesse={18} />
          </span>
        ) : eintrag.gehoert === true ? (
          <span className="karte__zusatz">Schon gehört</span>
        ) : eintrag.untertitel ? (
          <span className="karte__zusatz">{eintrag.untertitel}</span>
        ) : null}
      </button>
      {konfiguration.favoritenSchreibenVerfuegbar && (
        <button type="button" className="ziel herz" aria-label={favoritLabel(favorit)} aria-pressed={favorit} onClick={herz}>
          <Symbol name="herz" gefuellt={favorit} />
        </button>
      )}
    </li>
  );
}

export function CoverRaster({ kind, eintraege, label }: { kind: KindId; eintraege: MedienEintrag[]; label: string }) {
  return (
    <ul className="raster" aria-label={label}>
      {eintraege.map((e) => (
        <CoverKarte key={e.uri} kind={kind} eintrag={e} />
      ))}
    </ul>
  );
}
