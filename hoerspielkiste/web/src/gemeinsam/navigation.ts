import type { KindId, MedienUri } from "../../../src/shared/api-typen";

/** Ansichten der App. Navigation über den URL-Hash, ohne Router-Bibliothek. */
export type Route =
  | { seite: "start" }
  | { seite: "kind"; kind: KindId; ansicht: "bibliothek" | "suche" }
  | { seite: "folgen"; kind: KindId; uri: MedienUri }
  | { seite: "eltern" };

const KIND = /^\d{1,3}$/;

export function parseHash(hash: string): Route | null {
  const teile = hash.replace(/^#\/?/, "").split("/").filter((t) => t !== "");
  if (teile.length === 0) return null;
  if (teile[0] === "start" && teile.length === 1) return { seite: "start" };
  if (teile[0] === "eltern" && teile.length === 1) return { seite: "eltern" };
  if (teile[0] === "kind" && teile[1] !== undefined && KIND.test(teile[1])) {
    const kind = Number(teile[1]);
    if (teile.length === 2) return { seite: "kind", kind, ansicht: "bibliothek" };
    if (teile.length === 3 && teile[2] === "suche") return { seite: "kind", kind, ansicht: "suche" };
    if (teile.length === 4 && teile[2] === "folgen") {
      try {
        const uri = decodeURIComponent(teile[3]!);
        if (uri.length > 0 && uri.length <= 500) return { seite: "folgen", kind, uri };
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function routeZuHash(route: Route): string {
  switch (route.seite) {
    case "start":
      return "#/start";
    case "eltern":
      return "#/eltern";
    case "kind":
      return route.ansicht === "suche" ? `#/kind/${route.kind}/suche` : `#/kind/${route.kind}`;
    case "folgen":
      return `#/kind/${route.kind}/folgen/${encodeURIComponent(route.uri)}`;
  }
}

/** Route ist nur gültig, wenn das Kind in der Server-Konfiguration existiert. */
export function routeGueltig(route: Route, kinder: readonly KindId[]): boolean {
  return route.seite === "start" || route.seite === "eltern" || kinder.includes(route.kind);
}
