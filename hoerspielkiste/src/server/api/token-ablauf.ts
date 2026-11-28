/**
 * Ablaufdatum eines MA-Tokens, falls lokal ermittelbar (JWT mit "exp"). Der Token wird nur lokal
 * dekodiert und nie weitergegeben. Andere Formate → "nicht ermittelbar" (kein Fehler).
 * MA-Langzeit-Token gelten laut Anhang A 365 Tage ohne Verlängerung.
 */

export const WARN_TAGE = 30;
const TAG_MS = 24 * 60 * 60 * 1000;

export interface TokenAblauf {
  ablauf: string | null;
  warnung: boolean;
  text: string;
}

function base64UrlJson(teil: string): unknown {
  if (!/^[A-Za-z0-9_-]+$/.test(teil)) return undefined;
  try {
    return JSON.parse(Buffer.from(teil, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
}

export function ermittleTokenAblauf(token: string, jetzt: number): TokenAblauf {
  const teile = token.split(".");
  const nutzlast = teile.length === 3 ? base64UrlJson(teile[1]!) : undefined;
  const exp = typeof nutzlast === "object" && nutzlast !== null ? (nutzlast as { exp?: unknown }).exp : undefined;
  if (typeof exp !== "number" || !Number.isFinite(exp) || exp <= 0) {
    return { ablauf: null, warnung: false, text: "nicht ermittelbar" };
  }
  const ms = exp * 1000;
  const tage = Math.ceil((ms - jetzt) / TAG_MS);
  const warnung = tage <= WARN_TAGE;
  const text = tage <= 0 ? "abgelaufen – bitte neuen Token erzeugen" : `läuft in ${tage} ${tage === 1 ? "Tag" : "Tagen"} ab`;
  return { ablauf: new Date(ms).toISOString(), warnung, text };
}
