import { useEffect, useRef, type KeyboardEvent } from "react";

/** Nicht nativer, aber vollständig bedienbarer Dialog: Fokus startet auf „Abbrechen“, bleibt im Dialog, Escape schließt. */
export function BestaetigungsDialog({
  titel,
  bestaetigenText,
  laeuftText,
  laeuft,
  onAbbrechen,
  onBestaetigen,
}: {
  titel: string;
  bestaetigenText: string;
  laeuftText: string;
  laeuft: boolean;
  onAbbrechen: () => void;
  onBestaetigen: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const abbrechen = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    abbrechen.current?.focus();
  }, []);

  const taste = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (!laeuft) onAbbrechen();
      return;
    }
    if (e.key !== "Tab" || !box.current) return;
    const ziele = Array.from(box.current.querySelectorAll<HTMLButtonElement>("button:not([disabled])"));
    if (ziele.length === 0) return;
    const erstes = ziele[0]!;
    const letztes = ziele[ziele.length - 1]!;
    if (e.shiftKey && document.activeElement === erstes) {
      e.preventDefault();
      letztes.focus();
    } else if (!e.shiftKey && document.activeElement === letztes) {
      e.preventDefault();
      erstes.focus();
    }
  };

  return (
    <div className="dialog-hintergrund">
      <div ref={box} className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-titel" onKeyDown={taste}>
        <h2 id="dialog-titel" className="sektionstitel">
          {titel}
        </h2>
        <div className="dialog__knoepfe">
          <button ref={abbrechen} type="button" className="ziel knopf knopf--sekundaer" onClick={onAbbrechen} disabled={laeuft}>
            Abbrechen
          </button>
          <button type="button" className="ziel knopf knopf--gefahr" onClick={onBestaetigen} disabled={laeuft}>
            {laeuft ? laeuftText : bestaetigenText}
          </button>
        </div>
      </div>
    </div>
  );
}
