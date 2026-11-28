import { useEffect, useRef, useState } from "react";
import { PIN_MAX_LAENGE, pinAnhaengen } from "./logik";

const TASTEN = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

/** Maskierte PIN-Eingabe mit 3×4-Ziffernfeld. Die PIN liegt nur im Komponentenzustand. */
export function PinEingabe({
  onBestaetigen,
  fehler,
  versuch,
  sendet,
}: {
  onBestaetigen: (pin: string) => void;
  fehler: string | null;
  /** Zählt Fehlversuche; bei Änderung wird die Eingabe geleert und fokussiert. */
  versuch: number;
  sendet: boolean;
}) {
  const [pin, setPin] = useState("");
  const feld = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setPin("");
    if (versuch > 0) feld.current?.focus();
  }, [versuch]);

  const bestaetigen = () => {
    if (pin.length > 0 && !sendet) onBestaetigen(pin);
  };

  return (
    <form
      className="pin"
      onSubmit={(e) => {
        e.preventDefault();
        bestaetigen();
      }}
    >
      <p className="pin__text">Bitte gib die PIN ein.</p>
      <label htmlFor="pin-feld" className="nur-vorlesen">
        PIN
      </label>
      <input
        ref={feld}
        id="pin-feld"
        className="pin__feld"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={PIN_MAX_LAENGE}
        value={pin}
        onChange={(e) => setPin(e.currentTarget.value.slice(0, PIN_MAX_LAENGE))}
      />
      <p className="pin__fehler" aria-live="assertive" role="alert">
        {fehler ?? ""}
      </p>
      <div className="pin__feld-raster">
        {TASTEN.map((t) => (
          <button key={t} type="button" className="ziel pin__taste" aria-label={`Ziffer ${t}`} onClick={() => setPin((p) => pinAnhaengen(p, t))}>
            {t}
          </button>
        ))}
        <button type="button" className="ziel pin__taste pin__taste--text" onClick={() => setPin((p) => p.slice(0, -1))} disabled={pin.length === 0}>
          Löschen
        </button>
        <button type="button" className="ziel pin__taste" aria-label="Ziffer 0" onClick={() => setPin((p) => pinAnhaengen(p, "0"))}>
          0
        </button>
        <button type="submit" className="ziel pin__taste pin__taste--text pin__taste--primaer" disabled={pin.length === 0 || sendet}>
          Bestätigen
        </button>
      </div>
    </form>
  );
}
