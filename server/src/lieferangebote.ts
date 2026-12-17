/*
 * Lieferantenangebote (AG-JJJJ-NNNN): Fristen im Blick behalten.
 *
 * Positionen eines Kundenangebots können aus einem Lieferantenangebot stammen (quelle.ag).
 * Läuft das Lieferantenangebot ab, solange das Kundenangebot noch offen ist, bekommt die Person,
 * die das Kundenangebot erstellt hat, eine Mitteilung: 7 Tage vorher und am Ablauftag.
 * Nur intern, nie an Kunde oder Lieferant. Jede Mitteilung wird am Lieferantenangebot vermerkt,
 * damit sie auch nach einem Neustart nicht doppelt kommt.
 */
import { sql } from "./db.js";
import { senden as pushSenden } from "./push.js";

type Daten = Record<string, unknown>;
const OFFEN = ["entwurf", "pruef", "frei", "vers"];
const tag = (d: string) => Math.round(Date.parse(d + "T12:00:00Z") / 864e5);
const datum = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

export async function fristenPruefen(heute = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })): Promise<number> {
  const ang = await sql<{ id: string; d: Daten }[]>`select id, daten as d from daten where sammlung = 'angebote' and not geloescht`;
  const ags = new Map((await sql<{ id: string; d: Daten }[]>`select id, daten as d from daten where sammlung = 'lieferangebote' and not geloescht`).map((x) => [x.id, x.d]));
  let n = 0;
  for (const { id, d } of ang) {
    if (!OFFEN.includes(String(d.status ?? "entwurf"))) continue;
    const quellen = new Set(((d.positionen ?? []) as Daten[]).map((p) => String((p.quelle as Daten | undefined)?.ag ?? "")).filter(Boolean));
    for (const ag of quellen) {
      const g = ags.get(ag);
      const bis = String(g?.gueltig ?? "");
      if (!g || !/^\d{4}-\d{2}-\d{2}$/.test(bis) || g.status === "abgelehnt") continue;
      const rest = tag(bis) - tag(heute);
      if (rest !== 7 && rest !== 0) continue;
      const merk = `${id}|${rest}`, hinweise = (g.hinweise ?? {}) as Record<string, string>;
      if (hinweise[merk]) continue;
      const an = String((d.erstellt as Daten | undefined)?.von ?? "");
      const lief = String((g.lieferant as Daten | undefined)?.name ?? "Lieferant");
      await pushSenden([an], "lieferangebote",
        rest === 0 ? `Lieferantenangebot läuft heute ab: ${ag}` : `Lieferantenangebot läuft in 7 Tagen ab: ${ag}`,
        `${lief}, gültig bis ${datum(bis)} · steckt in ${id} (${String(d.betreff ?? "")})`, `/buero/#angebot=${encodeURIComponent(id)}`);
      await sql`update daten set daten = jsonb_set(daten, '{hinweise}', coalesce(daten->'hinweise', '{}'::jsonb) || ${sql.json({ [merk]: heute } as never)})
        where sammlung = 'lieferangebote' and id = ${ag}`;
      n++;
    }
  }
  return n;
}

export function fristenPlanen(): void {
  let zuletzt = "";
  setInterval(async () => {
    const jetzt = new Date();
    const uhr = jetzt.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
    const heute = jetzt.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
    if (uhr < "07:40" || zuletzt === heute) return;
    zuletzt = heute;
    try { await fristenPruefen(heute); } catch (e) { console.error("Fristen der Lieferantenangebote", (e as Error).message); }
  }, 60_000);
}
