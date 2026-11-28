/**
 * Heimnetz-Prüfung für alle /api-Routen.
 *
 * Maßgeblich ist ausschließlich die Socket-Absenderadresse (von @hono/node-server unter
 * c.env.incoming.socket.remoteAddress bereitgestellt). X-Forwarded-For und ähnliche Header werden
 * NICHT zur Freigabe verwendet – sie sind vom Absender frei wählbar. Die App läuft direkt auf Port 8099
 * (nicht über Ingress); das HA-Supervisor-Netz 172.30.x.x liegt ohnehin in 172.16/12.
 *
 * Erlaubt: 10/8, 172.16/12, 192.168/16 (RFC 1918), 127/8, ::1 und die IPv4-mapped-IPv6-Formen davon.
 * Nicht erlaubt (bewusst, laut Auftrag): IPv6-ULA, Link-Local, CGNAT 100.64/10 und alles Öffentliche.
 */
import type { Context, MiddlewareHandler } from "hono";

function ipv4Oktette(text: string): number[] | null {
  const teile = text.split(".");
  if (teile.length !== 4) return null;
  const zahlen: number[] = [];
  for (const t of teile) {
    if (!/^\d{1,3}$/.test(t)) return null;
    const n = Number(t);
    if (n > 255) return null;
    zahlen.push(n);
  }
  return zahlen;
}

function istPrivatesIpv4(o: readonly number[]): boolean {
  const [a = -1, b = -1] = o;
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** Wandelt die Hex-Form einer IPv4-mapped-Adresse ("c0a8:10a") in Oktette. */
function hexMappedOktette(rest: string): number[] | null {
  const m = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(rest);
  if (!m) return null;
  const hoch = parseInt(m[1]!, 16);
  const tief = parseInt(m[2]!, 16);
  return [hoch >> 8, hoch & 0xff, tief >> 8, tief & 0xff];
}

/** true, wenn die Adresse aus RFC 1918, Loopback oder deren IPv4-mapped-IPv6-Form stammt. */
export function istHeimnetzAdresse(adresse: string | undefined | null): boolean {
  if (typeof adresse !== "string") return false;
  let a = adresse.trim().toLowerCase();
  if (a.startsWith("[") && a.endsWith("]")) a = a.slice(1, -1);
  const zone = a.indexOf("%");
  if (zone >= 0) a = a.slice(0, zone);
  if (a === "") return false;

  const v4 = ipv4Oktette(a);
  if (v4) return istPrivatesIpv4(v4);

  if (a === "::1" || a === "0:0:0:0:0:0:0:1") return true;
  const rest = a.startsWith("::ffff:") ? a.slice(7) : /^(?:0{1,4}:){5}ffff:(.+)$/.exec(a)?.[1];
  if (rest !== undefined) {
    const oktette = ipv4Oktette(rest) ?? hexMappedOktette(rest);
    return oktette !== null && istPrivatesIpv4(oktette);
  }
  return false;
}

/** Bindings, die @hono/node-server in c.env bereitstellt (nur der genutzte Teil). */
export interface NodeBindings {
  incoming?: { socket?: { remoteAddress?: string | undefined } | undefined } | undefined;
}

/** Ermittelt die Absenderadresse einer Anfrage. */
export type AbsenderErmittler = (c: Context) => string | undefined;

/**
 * Adapter für @hono/node-server: liest die Socket-Adresse. Headern wird nicht vertraut.
 * In Tests wird dieselbe Funktion mit echten Adressen über app.request(…, env) ausgeübt.
 */
export const socketAbsender: AbsenderErmittler = (c) => {
  const env = c.env as NodeBindings | undefined;
  const adresse = env?.incoming?.socket?.remoteAddress;
  return typeof adresse === "string" ? adresse : undefined;
};

export const HEIMNETZ_FEHLER = {
  fehler: {
    code: "VERBOTEN",
    nachricht: "Die Hörspielkiste ist nur im Heimnetz erreichbar.",
  },
} as const;

/** Middleware: Absender außerhalb des Heimnetzes (oder unbekannt) → 403. */
export function heimnetzMiddleware(ermittle: AbsenderErmittler = socketAbsender): MiddlewareHandler {
  return async (c, next) => {
    if (!istHeimnetzAdresse(ermittle(c))) return c.json(HEIMNETZ_FEHLER, 403);
    await next();
  };
}
