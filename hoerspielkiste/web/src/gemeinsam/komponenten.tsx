import { useEffect, useRef, type ReactNode } from "react";
import { KIND_TEXTE } from "./api/logik";
import { Symbol, type SymbolName } from "./symbole";

/** h1 einer Ansicht; erhält beim Ansichtswechsel den Fokus. */
export function AnsichtsTitel({ children, className = "bereichstitel" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <h1 ref={ref} tabIndex={-1} className={className}>
      {children}
    </h1>
  );
}

/** Quadratischer 64-px-Symbolknopf mit deutschem aria-label. */
export function SymbolKnopf({
  symbol,
  label,
  onClick,
  disabled,
  gefuellt,
  className = "",
  laedt = false,
  "aria-expanded": ausgeklappt,
}: {
  symbol: SymbolName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  gefuellt?: boolean;
  className?: string;
  /** Befehl unterwegs: Ladeanzeige statt Symbol, Knopf gesperrt. */
  laedt?: boolean;
  /** Für Auf-/Zuklapp-Knöpfe. */
  "aria-expanded"?: boolean;
}) {
  return (
    <button
      type="button"
      className={`ziel symbolknopf ${className}`}
      aria-expanded={ausgeklappt}
      aria-label={laedt ? `${label} – einen Moment` : label}
      aria-busy={laedt || undefined}
      title={label}
      onClick={onClick}
      disabled={disabled || laedt}
    >
      {laedt ? <span className="ladeindikator ladeindikator--knopf" aria-hidden="true" /> : <Symbol name={symbol} gefuellt={gefuellt} />}
    </button>
  );
}

export type ZustandsArt = "laden" | "leer" | "fehler";

/** Einheitliche Zustandsfläche für Laden, Leer und Fehler (kindgerecht, ohne technische Details). */
export function ZustandsFlaeche({
  art,
  onWiederholen,
  leerHilfe,
  leerTitel = KIND_TEXTE.leerTitel,
}: {
  art: ZustandsArt;
  onWiederholen?: () => void;
  leerHilfe?: string;
  leerTitel?: string;
}) {
  if (art === "laden") {
    return (
      <div className="zustand" role="status" aria-live="polite">
        <div className="statussymbol statussymbol--laden" aria-label="Wird geladen" role="img">
          <span className="ladeindikator" />
        </div>
        <p className="zustand__titel">{KIND_TEXTE.laden}</p>
      </div>
    );
  }
  if (art === "leer") {
    return (
      <div className="zustand" role="status" aria-live="polite">
        <span className="zustand__symbol">
          <Symbol name="buch" groesse={48} />
        </span>
        <p className="zustand__titel">{leerTitel}</p>
        {leerHilfe && <p className="zustand__hilfe">{leerHilfe}</p>}
      </div>
    );
  }
  return (
    <div className="zustand zustand--fehler" role="alert">
      <span className="zustand__symbol">
        <Symbol name="stecker" groesse={48} />
      </span>
      <p className="zustand__titel">{KIND_TEXTE.fehlerTitel}</p>
      <p className="zustand__hilfe">{KIND_TEXTE.fehlerHilfe}</p>
      {onWiederholen && (
        <button type="button" className="ziel knopf knopf--primaer" onClick={onWiederholen}>
          Wiederholen
        </button>
      )}
    </div>
  );
}

/** Nicht modales Banner oberhalb der Jetzt-läuft-Leiste. */
export function VerbindungsHinweis({ sichtbar }: { sichtbar: boolean }) {
  return (
    <div className="verbindungshinweis-region" aria-live="polite">
      {sichtbar && (
        <div className="verbindungshinweis" role="status">
          <Symbol name="stecker" />
          <span>{KIND_TEXTE.verbindung}</span>
        </div>
      )}
    </div>
  );
}

/** Hinweisfläche (Information, Warnung, Fehler) – mit Symbol, Titel und Text, nie nur Farbe. */
export function HinweisFlaeche({ variante, titel, children }: { variante: "info" | "warnung" | "fehler"; titel: string; children?: ReactNode }) {
  const symbol: SymbolName = variante === "info" ? "buch" : variante === "warnung" ? "warnung" : "fehler";
  return (
    <div className={`hinweis hinweis--${variante}`}>
      <Symbol name={symbol} />
      <div>
        <p className="hinweis__titel">{titel}</p>
        {children && <div className="hinweis__text">{children}</div>}
      </div>
    </div>
  );
}

/** Cover aus der Server-URL oder lokaler Platzhalter mit Musiknote. */
export function Cover({ url, titel, className = "cover" }: { url?: string | undefined; titel: string; className?: string }) {
  // Nur Bilder derselben Herkunft (App-Server bzw. MA-Bildproxy über den App-Server).
  if (url && url.startsWith("/") && !url.startsWith("//")) {
    return <img className={className} src={url} alt={`Cover: ${titel}`} loading="lazy" />;
  }
  return (
    <span className={`${className} cover--platzhalter`}>
      <Symbol name="note" groesse={40} />
    </span>
  );
}
