import type { CSSProperties } from "react";
import type { OeffentlichesKind } from "../../../src/shared/api-typen";
import { AnsichtsTitel, Cover, SymbolKnopf } from "../gemeinsam/komponenten";
import { useApp } from "../gemeinsam/kontext";
import { hatWiedergabe } from "../jetztlaeuft/logik";
import { usePlayPause } from "../jetztlaeuft/usePlayPause";
import { Signet } from "./Signet";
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
        {laeuft && (
          <>
            <Cover url={status.folge.bildUrl} titel={status.folge.titel} className="cover kachel__cover" />
            <span className="kachel__titel" title={status.folge.titel}>
              {status.folge.titel}
            </span>
          </>
        )}
      </button>
      {laeuft && (
        <SymbolKnopf
          className="kachel__play"
          symbol={spielt ? "pause" : "play"}
          gefuellt
          label={spielt ? `Wiedergabe pausieren: ${kind.name}` : `Wiedergabe starten: ${kind.name}`}
          laedt={playPause.wartet}
          onClick={playPause.umschalten}
        />
      )}
    </li>
  );
}

export function Startbildschirm() {
  const { konfiguration, navigiere } = useApp();
  return (
    <div className="seite">
      <header className="kopf">
        <Signet />
        <AnsichtsTitel className="wortmarke">Hörspielkiste</AnsichtsTitel>
        <span className="kopf__luecke" />
        <SymbolKnopf symbol="schloss" label="Elternbereich öffnen" onClick={() => navigiere({ seite: "eltern" })} />
      </header>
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
