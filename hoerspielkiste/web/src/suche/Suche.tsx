import { useEffect, useMemo, useRef, useState } from "react";
import type { KindId, SucheAntwort } from "../../../src/shared/api-typen";
import { ZustandsFlaeche } from "../gemeinsam/komponenten";
import { useApp } from "../gemeinsam/kontext";
import { Symbol } from "../gemeinsam/symbole";
import { CoverRaster } from "../kind/CoverKarte";
import { erkannterText, gruppiereErgebnisse, spracherkennungKlasse, SUCHE_DEBOUNCE_MS, SUCHE_MAX_LAENGE, suchbegriff, type Spracherkennung } from "./logik";

type SuchZustand =
  | { art: "bereit" }
  | { art: "laden" }
  | { art: "fehler" }
  | { art: "daten"; antwort: SucheAntwort };

export function Suche({ kind }: { kind: KindId }) {
  const { api, live } = useApp();
  const [eingabe, setEingabe] = useState("");
  const [zustand, setZustand] = useState<SuchZustand>({ art: "bereit" });
  const [runde, setRunde] = useState(0);
  const [hoert, setHoert] = useState(false);
  const [sprachStatus, setSprachStatus] = useState("");
  const erkennung = useRef<Spracherkennung | null>(null);
  const feld = useRef<HTMLInputElement>(null);
  const SpracheKlasse = useMemo(() => spracherkennungKlasse(window), []);
  const begriff = suchbegriff(eingabe);

  useEffect(() => {
    if (begriff === null) {
      setZustand({ art: "bereit" });
      return undefined;
    }
    let aktiv = true;
    const timer = setTimeout(() => {
      setZustand({ art: "laden" });
      api("suche", { kind, anfrage: { q: begriff } }).then(
        (antwort) => {
          if (aktiv) setZustand({ art: "daten", antwort });
        },
        (f: unknown) => {
          live.meldeFehler(f);
          if (aktiv) setZustand({ art: "fehler" });
        },
      );
    }, SUCHE_DEBOUNCE_MS);
    return () => {
      aktiv = false;
      clearTimeout(timer);
    };
  }, [api, kind, begriff, runde, live.meldeFehler]);

  useEffect(() => () => erkennung.current?.stop(), []);

  const sprache = () => {
    if (!SpracheKlasse) return;
    if (hoert) {
      erkennung.current?.stop();
      return;
    }
    const e = new SpracheKlasse();
    e.lang = "de-DE";
    e.interimResults = false;
    e.maxAlternatives = 1;
    e.onresult = (ev) => {
      const text = erkannterText(ev);
      if (text) setEingabe(text.slice(0, SUCHE_MAX_LAENGE));
    };
    e.onend = () => {
      setHoert(false);
      setSprachStatus("Spracheingabe beendet");
      erkennung.current = null;
    };
    e.onerror = e.onend;
    erkennung.current = e;
    try {
      e.start();
      setHoert(true);
      setSprachStatus("Spracheingabe läuft");
    } catch {
      erkennung.current = null;
    }
  };

  const gruppen = zustand.art === "daten" ? gruppiereErgebnisse(zustand.antwort) : [];

  return (
    <div className="suche">
      <form className="suche__form" role="search" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="suchfeld" className="suche__label">
          Hörspiele suchen
        </label>
        <div className="suche__zeile">
          <div className="suchfeld">
            <span className="suchfeld__symbol">
              <Symbol name="lupe" />
            </span>
            <input
              ref={feld}
              id="suchfeld"
              className="suchfeld__eingabe"
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              maxLength={SUCHE_MAX_LAENGE}
              value={eingabe}
              onChange={(e) => setEingabe(e.currentTarget.value)}
            />
            {eingabe !== "" && (
              <button
                type="button"
                className="ziel symbolknopf suchfeld__loeschen"
                aria-label="Eingabe löschen"
                onClick={() => {
                  setEingabe("");
                  feld.current?.focus();
                }}
              >
                <Symbol name="schliessen" />
              </button>
            )}
          </div>
          {SpracheKlasse && (
            <button
              type="button"
              className={`ziel symbolknopf${hoert ? " symbolknopf--aktiv" : ""}`}
              aria-label={hoert ? "Spracheingabe beenden" : "Suche per Spracheingabe starten"}
              onClick={sprache}
            >
              <Symbol name="mikro" />
            </button>
          )}
        </div>
        <p className="nur-vorlesen" aria-live="polite">
          {sprachStatus}
        </p>
      </form>

      {zustand.art === "bereit" && (
        <div className="zustand">
          <span className="zustand__symbol">
            <Symbol name="lupe" groesse={48} />
          </span>
          <p className="zustand__titel">Such nach deinem Hörspiel.</p>
        </div>
      )}
      {zustand.art === "laden" && <ZustandsFlaeche art="laden" />}
      {zustand.art === "fehler" && <ZustandsFlaeche art="fehler" onWiederholen={() => setRunde((r) => r + 1)} />}
      {zustand.art === "daten" && gruppen.length === 0 && <ZustandsFlaeche art="leer" leerHilfe="Probier ein anderes Wort." />}
      {gruppen.map((g) => (
        <section key={g.schluessel} className="sektion" aria-labelledby={`gruppe-${g.schluessel}`}>
          <h2 id={`gruppe-${g.schluessel}`} className="sektionstitel">
            {g.titel}
          </h2>
          <CoverRaster kind={kind} eintraege={g.eintraege} label={g.titel} />
        </section>
      ))}
    </div>
  );
}
