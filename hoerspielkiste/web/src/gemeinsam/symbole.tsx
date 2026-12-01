/** Lokale, schlichte Symbole als Inline-SVG (keine externen Icon-Pakete). Immer dekorativ: aria-hidden. */
const PFADE = {
  zurueck: "M15 5 8 12l7 7",
  weiterPfeil: "M9 5l7 7-7 7",
  schloss: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z",
  play: "M8 5v14l11-7z",
  pause: "M7 5h3v14H7zM14 5h3v14h-3z",
  vor: "M5 5v14l9-7zM16 5h3v14h-3z",
  zurueckTitel: "M19 5v14l-9-7zM5 5h3v14H5z",
  minus: "M5 12h14",
  plus: "M12 5v14M5 12h14",
  note: "M9 18V6l10-2v12M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zm10-2a3 3 0 1 1-3-3 3 3 0 0 1 3 3z",
  lupe: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5",
  mikro: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  schliessen: "M6 6l12 12M18 6 6 18",
  herz: "M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z",
  haken: "M5 12l5 5 9-10",
  buch: "M4 5h7a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-7v14h7z",
  warnung: "M12 3 2 21h20zM12 10v5M12 18v.5",
  stopp: "M6 6h12v12H6z",
  fehler: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v6M12 16v.5",
  stecker: "M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4",
  aufklappen: "M6 15l6-6 6 6",
  zuklappen: "M6 9l6 6 6-6",
} as const;

export type SymbolName = keyof typeof PFADE;

export function Symbol({ name, gefuellt = false, groesse = 28 }: { name: SymbolName; gefuellt?: boolean; groesse?: number }) {
  return (
    <svg
      className="symbol"
      viewBox="0 0 24 24"
      width={groesse}
      height={groesse}
      aria-hidden="true"
      focusable="false"
      fill={gefuellt ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PFADE[name]} />
    </svg>
  );
}
