import { useCallback, useEffect, useRef, useState } from "react";
import type { JetztLaeuft, KindId, SseEreignis } from "../../../src/shared/api-typen";
import { istMaNichtErreichbar, type ApiAufruf } from "../gemeinsam/api/logik";
import { LiveVerbindung, type EventQuelleKlasse } from "../gemeinsam/api/live";
import { wendeEreignisAn, zaehleFortschritt, type StatusSammlung } from "./logik";

export interface LiveZustand {
  stati: StatusSammlung;
  /** SSE-Verbindung nach einem Fehler noch nicht wiederhergestellt. */
  sseGetrennt: boolean;
  /** Server meldet MA als nicht erreichbar. */
  maGetrennt: boolean;
  /** Status eines Kindes setzen (z. B. nach Steuerung). */
  setzeStatus: (s: JetztLaeuft) => void;
  /** Meldet einen Fehler eines Aufrufs (MA_NICHT_ERREICHBAR → Hinweis). */
  meldeFehler: (fehler: unknown) => void;
}

/**
 * Live-Status aller Kinder: einmal laden, dann SSE. Bei visibilitychange → "visible"
 * wird der Status neu geladen und die SSE-Verbindung bei Bedarf neu aufgebaut. Kein Polling.
 */
export function useLive(api: ApiAufruf, kinder: readonly KindId[], EventQuelle: EventQuelleKlasse | undefined): LiveZustand {
  const [stati, setStati] = useState<StatusSammlung>({});
  const [sseGetrennt, setSseGetrennt] = useState(false);
  const [maGetrennt, setMaGetrennt] = useState(false);
  const kinderSchluessel = kinder.join(",");
  const verbindungRef = useRef<LiveVerbindung | null>(null);

  const meldeFehler = useCallback((fehler: unknown) => {
    if (istMaNichtErreichbar(fehler)) setMaGetrennt(true);
  }, []);

  const ladeAlle = useCallback(() => {
    for (const kind of kinderSchluessel ? kinderSchluessel.split(",").map(Number) : []) {
      api("jetztLaeuft", { kind }).then(
        (s) => {
          setStati((alt) => ({ ...alt, [kind]: s }));
          setMaGetrennt(false);
        },
        meldeFehler,
      );
    }
  }, [api, kinderSchluessel, meldeFehler]);

  useEffect(() => {
    ladeAlle();
    if (!EventQuelle) return undefined;
    const verbindung = new LiveVerbindung(EventQuelle, {
      ereignis: (e: SseEreignis) => {
        if (e.typ === "verbindung") setMaGetrennt(!e.maVerbunden);
        else setStati((alt) => wendeEreignisAn(alt, e));
      },
      verbunden: (v) => setSseGetrennt(!v),
    });
    verbindungRef.current = verbindung;
    verbindung.starten();
    const sichtbar = () => {
      if (document.visibilityState === "visible") {
        ladeAlle();
        verbindung.sicherstellen();
      }
    };
    document.addEventListener("visibilitychange", sichtbar);
    return () => {
      document.removeEventListener("visibilitychange", sichtbar);
      verbindung.beenden();
      verbindungRef.current = null;
    };
  }, [ladeAlle, EventQuelle]);

  // Lokales Hochzählen des Fortschritts, nur solange etwas spielt.
  const spieltIrgendwo = Object.values(stati).some((s) => s.zustand === "spielt");
  useEffect(() => {
    if (!spieltIrgendwo) return undefined;
    const id = setInterval(() => setStati((alt) => zaehleFortschritt(alt, 1)), 1000);
    return () => clearInterval(id);
  }, [spieltIrgendwo]);

  const setzeStatus = useCallback((s: JetztLaeuft) => setStati((alt) => ({ ...alt, [s.kind]: s })), []);

  return { stati, sseGetrennt, maGetrennt, setzeStatus, meldeFehler };
}
