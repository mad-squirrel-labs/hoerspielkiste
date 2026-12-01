import { useEffect, useRef, useState } from "react";
import type { KindId, SteuerAktion } from "../../../src/shared/api-typen";
import { Cover, SymbolKnopf, VerbindungsHinweis } from "../gemeinsam/komponenten";
import { usePlayPause } from "./usePlayPause";
import { useApp } from "../gemeinsam/kontext";
import { Symbol } from "../gemeinsam/symbole";
import {
  begrenzeLautstaerke,
  fortschrittAnzeige,
  hatWiedergabe,
  kapitelText,
  LAUTSTAERKE_SCHRITT,
  leseLeisteZu,
  schreibeLeisteZu,
  wirksamesMaximum,
} from "./logik";

/** Verzögerung, bevor ein Schiebereglerwert gesendet wird (verhindert Anfrageflut beim Ziehen). */
const REGLER_VERZOEGERUNG_MS = 250;

function LautstaerkeSteuerung({ kind }: { kind: KindId }) {
  const { api, live, konfiguration } = useApp();
  const status = live.stati[kind];
  const max = wirksamesMaximum(konfiguration.maxLautstaerke, status?.maxLautstaerke);
  const serverWert = status?.lautstaerke ?? null;
  const [wert, setWert] = useState<number | null>(serverWert === null ? null : begrenzeLautstaerke(serverWert, max, 0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (serverWert !== null) setWert(begrenzeLautstaerke(serverWert, max, 0));
  }, [serverWert, max]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const bedienbar = wert !== null && status?.erreichbar !== false;
  const aktuell = wert ?? 0;

  const senden = (ziel: number) => {
    const sicher = begrenzeLautstaerke(ziel, max, aktuell);
    api("lautstaerke", { kind, anfrage: { lautstaerke: sicher } }).then((a) => {
      if (typeof a.lautstaerke === "number") setWert(begrenzeLautstaerke(a.lautstaerke, max, sicher));
    }, live.meldeFehler);
  };

  const schritt = (delta: number) => {
    const ziel = begrenzeLautstaerke(aktuell + delta, max, aktuell);
    if (ziel === aktuell) return;
    setWert(ziel);
    senden(ziel);
  };

  return (
    <div className="lautstaerke" role="group" aria-label="Lautstärke">
      <SymbolKnopf symbol="minus" label="Lautstärke verringern" disabled={!bedienbar || aktuell <= 0} onClick={() => schritt(-LAUTSTAERKE_SCHRITT)} />
      <input
        type="range"
        className="lautstaerke__regler"
        aria-label="Lautstärke"
        min={0}
        max={max}
        step={1}
        value={aktuell}
        disabled={!bedienbar}
        aria-valuetext={`${aktuell} von ${max}`}
        onChange={(e) => {
          const ziel = begrenzeLautstaerke(e.currentTarget.value, max, aktuell);
          setWert(ziel);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => senden(ziel), REGLER_VERZOEGERUNG_MS);
        }}
      />
      <SymbolKnopf symbol="plus" label="Lautstärke erhöhen" disabled={!bedienbar || aktuell >= max} onClick={() => schritt(LAUTSTAERKE_SCHRITT)} />
    </div>
  );
}

/** Fixierte Wiedergabeleiste des Kinderbereichs; zuklappbar (dann nur Cover, Titel und Play/Pause). */
export function JetztLaeuftLeiste({ kind }: { kind: KindId }) {
  const { api, live, speicher } = useApp();
  const [zu, setZu] = useState(() => leseLeisteZu(speicher));
  const umschalten = () => {
    setZu((alt) => {
      schreibeLeisteZu(speicher, !alt);
      return !alt;
    });
  };
  const status = live.stati[kind];
  const laeuft = hatWiedergabe(status);
  const spielt = laeuft && status.zustand === "spielt";
  const fortschritt = laeuft ? fortschrittAnzeige(status) : null;
  const kapitel = laeuft ? kapitelText(status) : null;

  const playPause = usePlayPause(kind);
  const steuern = (aktion: SteuerAktion) => {
    api("steuerung", { kind, anfrage: { aktion } }).catch(live.meldeFehler);
  };

  return (
    <div className="unten">
      <VerbindungsHinweis sichtbar={live.sseGetrennt || live.maGetrennt} />
      <section className={zu ? "leiste leiste--zu" : "leiste"} aria-label="Jetzt läuft">
        <div className="leiste__info">
          {laeuft ? (
            <>
              <Cover url={status.folge.bildUrl} titel={status.folge.titel} className="cover leiste__cover" />
              <div className="leiste__text">
                <p className="leiste__titel" title={status.folge.titel}>
                  {status.folge.titel}
                </p>
                {kapitel && (
                  <p className="leiste__kapitel" title={kapitel}>
                    {kapitel}
                  </p>
                )}
              </div>
            </>
          ) : (
            <>
              <span className="cover leiste__cover cover--platzhalter">
                <Symbol name="note" />
              </span>
              <p className="leiste__titel leiste__leer">Gerade läuft nichts.</p>
            </>
          )}
        </div>
        <SymbolKnopf
          className="leiste__umschalter"
          symbol={zu ? "aufklappen" : "zuklappen"}
          label={zu ? "Wiedergabe-Leiste aufklappen" : "Wiedergabe-Leiste zuklappen"}
          aria-expanded={!zu}
          onClick={umschalten}
        />
        {!zu && fortschritt && (
          <div className="leiste__fortschritt">
            <div
              className="fortschritt"
              role="progressbar"
              aria-label={`Fortschritt ${fortschritt.bezug}`}
              aria-valuemin={0}
              aria-valuemax={fortschritt.gesamt}
              aria-valuenow={fortschritt.aktuell}
              aria-valuetext={fortschritt.text}
            >
              <div className="fortschritt__balken" style={{ width: `${fortschritt.prozent}%` }} />
            </div>
            <p className="leiste__zeit" aria-hidden="true">
              {fortschritt.text}
            </p>
          </div>
        )}
        <div className="leiste__steuerung" role="group" aria-label="Wiedergabe">
          {!zu && (
            <SymbolKnopf symbol="zurueckTitel" gefuellt label="Vorheriger Titel" disabled={!laeuft} onClick={() => steuern("zurueck")} />
          )}
          <SymbolKnopf
            className="symbolknopf--primaer"
            symbol={spielt ? "pause" : "play"}
            gefuellt
            label={spielt ? "Wiedergabe pausieren" : "Wiedergabe starten"}
            disabled={!laeuft}
            laedt={playPause.wartet}
            onClick={playPause.umschalten}
          />
          {!zu && <SymbolKnopf symbol="vor" gefuellt label="Nächster Titel" disabled={!laeuft} onClick={() => steuern("weiter")} />}
        </div>
        {!zu && <LautstaerkeSteuerung kind={kind} />}
      </section>
    </div>
  );
}
