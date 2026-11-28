import { useCallback, useEffect, useRef, useState } from "react";
import { alsApiFehler, type ApiFehler } from "./logik";

export type DatenZustand<T> =
  | { art: "laden" }
  | { art: "leer" }
  | { art: "fehler"; fehler: ApiFehler }
  | { art: "daten"; daten: T };

/** Lädt Daten und liefert Laden/Leer/Fehler/Daten. `schluessel` löst bei Änderung ein Neuladen aus. */
export function useDaten<T>(
  laden: () => Promise<T>,
  istLeer: (daten: T) => boolean,
  schluessel: string,
): { zustand: DatenZustand<T>; neuLaden: () => void } {
  const [zustand, setZustand] = useState<DatenZustand<T>>({ art: "laden" });
  const [runde, setRunde] = useState(0);
  const ladenRef = useRef(laden);
  const leerRef = useRef(istLeer);
  ladenRef.current = laden;
  leerRef.current = istLeer;

  useEffect(() => {
    let aktiv = true;
    setZustand({ art: "laden" });
    ladenRef.current().then(
      (daten) => {
        if (aktiv) setZustand(leerRef.current(daten) ? { art: "leer" } : { art: "daten", daten });
      },
      (fehler: unknown) => {
        if (aktiv) setZustand({ art: "fehler", fehler: alsApiFehler(fehler) });
      },
    );
    return () => {
      aktiv = false;
    };
  }, [schluessel, runde]);

  const neuLaden = useCallback(() => setRunde((r) => r + 1), []);
  return { zustand, neuLaden };
}
