/*
 * Leihgeräte (zuerst Notbrenner, später z. B. ein Heizmobil).
 *
 * Wo ein Gerät gerade ist, ergibt sich allein aus seinen Bewegungen: Lager, Fahrzeug eines
 * Monteurs, beim Kunden eingebaut oder in Wartung. Bewegungen werden nur angehängt, nie geändert.
 * Zwei Handys können offline gleichzeitig buchen, darum werden sie hier nach ihrer ID
 * zusammengeführt und nach Zeit sortiert. Daraus entstehen die Einsätze beim Kunden, die das
 * Büro abrechnet. Welcher Einsatz schon auf einer Rechnung steht, schreibt nur der Server
 * (beim Festschreiben bzw. Stornieren einer Rechnung).
 */
import { sql } from "./db.js";

type Daten = Record<string, unknown>;

export const LEIH_ORTE = ["lager", "fahrzeug", "kunde", "wartung"] as const;
export type LeihOrt = (typeof LEIH_ORTE)[number];

/** Felder, die ein Monteur an einem Gerät ändern darf: nur der Standort über Bewegungen. */
export const LEIH_MONTEUR = ["bewegungen", "status", "bei", "nv", "seit"] as const;

export interface Einsatz {
  id: string;
  nv: string;
  von: string;
  bis: string | null;
  tage: number | null;
  re: string | null;
}

const tagZahl = (d: string) => Math.round(Date.parse(d + "T12:00:00Z") / 864e5);

export function bewegungenVon(d: Daten): Daten[] {
  return ((d.bewegungen ?? []) as Daten[]).filter((x) => x && x.id && LEIH_ORTE.includes(String(x.aktion) as LeihOrt));
}

/** Führt die Bewegungen zusammen und setzt den Standort aus der letzten Bewegung. */
export function leihBuchungen(alt: Daten | null, neu: Daten): void {
  const alle = new Map<string, Daten>();
  for (const x of [...bewegungenVon(alt ?? {}), ...bewegungenVon(neu)]) if (!alle.has(String(x.id))) alle.set(String(x.id), x);
  const B = [...alle.values()].sort((a, b) => String(a.zeit ?? "").localeCompare(String(b.zeit ?? "")));
  neu.bewegungen = B;
  const l = B.at(-1);
  neu.status = l ? String(l.aktion) : "lager";
  neu.bei = l && l.aktion === "fahrzeug" ? String(l.bei ?? l.von ?? "") : null;
  neu.nv = l && l.aktion === "kunde" ? String(l.nv ?? "") : null;
  neu.seit = l ? String(l.datum ?? String(l.zeit ?? "").slice(0, 10)) : null;
}

/** Einsätze beim Kunden: vom Einbau bis zur nächsten Bewegung. Gezählt wird jeder angefangene Kalendertag. */
export function einsaetze(d: Daten): Einsatz[] {
  const B = bewegungenVon(d), ab = (d.abgerechnet ?? {}) as Record<string, string>;
  const out: Einsatz[] = [];
  B.forEach((x, i) => {
    if (x.aktion !== "kunde") return;
    const von = String(x.datum ?? String(x.zeit ?? "").slice(0, 10));
    const n = B[i + 1];
    const bis = n ? String(n.datum ?? String(n.zeit ?? "").slice(0, 10)) : null;
    out.push({ id: String(x.id), nv: String(x.nv ?? ""), von, bis, tage: bis ? Math.max(1, tagZahl(bis) - tagZahl(von) + 1) : null, re: ab[String(x.id)] ?? null });
  });
  return out;
}

/**
 * Vermerkt die Rechnung an den Einsätzen eines Geräts. Mit re = null wird der Vermerk wieder
 * gelöscht, aber nur dort, wo noch die stornierte Rechnung `bisher` steht.
 */
export async function einsatzAbrechnen(geraet: string, einsatzIds: string[], re: string | null, bisher: string | null, db: typeof sql = sql): Promise<void> {
  const [z] = await db<{ d: Daten }[]>`select daten as d from daten where sammlung = 'leihgeraete' and id = ${geraet} and not geloescht for update`;
  if (!z) return;
  const ab = { ...((z.d.abgerechnet ?? {}) as Record<string, string>) };
  for (const e of einsatzIds) {
    if (re) ab[e] = re;
    else if (!bisher || ab[e] === bisher) delete ab[e];
  }
  await db`update daten set daten = daten || ${db.json({ abgerechnet: ab } as never)}, version = version + 1, geaendert_am = clock_timestamp()
    where sammlung = 'leihgeraete' and id = ${geraet}`;
}
