import type { CSSProperties } from "react";
import type { OeffentlichesKind } from "../../../src/shared/api-typen";
import { Cover, SymbolKnopf } from "../gemeinsam/komponenten";
import { Symbol } from "../gemeinsam/symbole";
import { useApp } from "../gemeinsam/kontext";
import { Seitenkopf } from "../gemeinsam/Seitenkopf";
import { hatWiedergabe } from "../jetztlaeuft/logik";
import { usePlayPause } from "../jetztlaeuft/usePlayPause";
import { initiale, kachelFarben } from "./logik";

function KinderKachel({ kind }: { kind: OeffentlichesKind }) {
  const { live, api, navigiere } = useApp();
  const status = live.stati[kind.id];
  const farben = kachelFarben(kind.farbe);
  const stil = {
    "--kachel-farbe": farben.hintergrund,
    "--kachel-text": farben.text,
    "--kachel-kontur": farben.kontur,
  } as CSSProperties;
  const laeuft = hatWiedergabe(status);
  const spielt = laeuft && status.zustand === "spielt";

  const playPause = usePlayPause(kind.id);
  const playLabel = spielt ? `Wiedergabe pausieren: ${kind.name}` : `Wiedergabe starten: ${kind.name}`;

  return (
    <li className={`kachel${farben.auflage ? " kachel--auflage" : ""}`} style={stil}>
      <button
        type="button"
        className="ziel kachel__oeffnen"
        aria-label={`Bereich öffnen: ${kind.name}`}
        onClick={() => navigiere({ seite: "kind", kind: kind.id, ansicht: "bibliothek" })}
      >
        {kind.fotoUrl ? (
          <img className="kachel__foto" src={kind.fotoUrl} alt="" />
        ) : (
          <span className="kachel__initiale" aria-hidden="true">
            {initiale(kind.name)}
          </span>
        )}
        <span className="kachel__name">{kind.name}</span>
      </button>
      {laeuft && (
        <div className="kachel__jetzt">
          <button
            type="button"
            className="ziel kachel__cover-knopf"
            aria-label={playPause.wartet ? `${playLabel} – einen Moment` : playLabel}
            aria-busy={playPause.wartet || undefined}
            title={playLabel}
            disabled={playPause.wartet}
            onClick={playPause.umschalten}
          >
            <Cover url={status.folge.bildUrl} titel={status.folge.titel} className="cover kachel__cover" />
            <span className={`kachel__playsymbol${spielt ? " kachel__playsymbol--spielt" : ""}`} aria-hidden="true">
              {playPause.wartet ? (
                <span className="ladeindikator ladeindikator--knopf" />
              ) : (
                <Symbol name={spielt ? "pause" : "play"} gefuellt groesse={40} />
              )}
            </span>
          </button>
          <span className="kachel__titel" title={status.folge.titel}>
            {status.folge.titel}
          </span>
        </div>
      )}
    </li>
  );
}

export function Startbildschirm() {
  const { konfiguration, navigiere } = useApp();
  return (
    <div className="seite">
      <Seitenkopf
        titel="Hörspielkiste"
        untertitel="Wer möchte hören?"
        aktionen={<SymbolKnopf symbol="schloss" label="Elternbereich öffnen" onClick={() => navigiere({ seite: "eltern" })} />}
      />
      <main>
        <ul className="kacheln" aria-label="Bereiche">
          {konfiguration.kinder.map((k) => (
            <KinderKachel key={k.id} kind={k} />
          ))}
        </ul>
      </main>
    </div>
  );
}
