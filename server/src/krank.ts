import { sql } from "./db.js";
import { mailSenden } from "./mail.js";
import { esc, firmaLaden, mailHtml, VON_INFO } from "./mailvorlage.js";
import { planerIds, senden } from "./push.js";
import { protokolliere } from "./protokoll.js";
import type { Benutzer } from "./sitzung.js";

type Daten = Record<string, unknown>;
const tag = (d: unknown) => new Date(String(d) + "T12:00").toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });

/**
 * Krankmeldung aus der App. Es geht keine Mail an Kunden.
 * Service (Service-E-Mail aus den Firmendaten) und der Vorgesetzte (am Mitarbeiter, sonst die
 * Geschäftsführung) bekommen eine Mail mit hoher Priorität und den betroffenen Terminen.
 * Kein Grund, keine Diagnose: in der Mail steht nur „krank gemeldet“, im Plan nur „Abwesend“.
 */
export async function krankGemeldet(neu: Daten, b: Benutzer): Promise<void> {
  const von = String(neu.von), bis = String(neu.bis || neu.von);
  const termine = await sql<{ d: Daten; ort: string | null }[]>`
    select o.daten as d, a.daten->>'ort' as ort from daten o
      left join daten a on a.sammlung = 'anlagen' and a.id = o.daten->>'nv'
    where o.sammlung = 'auftraege' and not o.geloescht and o.daten->>'tech' = ${b.id}
      and o.daten->>'status' = 'geplant' and o.daten->>'date' between ${von} and ${bis}
    order by o.daten->>'date', o.daten->>'time'`;
  const [allg] = await sql<{ d: Daten }[]>`select daten as d from daten where sammlung = 'einstellungen' and id = 'allgemein'`;
  const service = String(((allg?.d?.firma ?? {}) as Daten).mail || VON_INFO());
  const [ich] = await sql<{ vorgesetzter: string | null }[]>`select vorgesetzter from mitarbeiter where id = ${b.id}`;
  const chefs = ich?.vorgesetzter
    ? await sql<{ email: string; name: string }[]>`select email, name from mitarbeiter where id = ${ich.vorgesetzter} and aktiv and not gesperrt`
    : await sql<{ email: string; name: string }[]>`select email, name from mitarbeiter where rolle = 'Geschäftsführung' and aktiv and not gesperrt and id <> ${b.id}`;
  const zeitraum = von === bis ? tag(von) : `${tag(von)} bis voraussichtlich ${tag(bis)}`;
  const betreff = `Krankmeldung ${b.name}${termine.length ? ` · ${termine.length} ${termine.length === 1 ? "Termin erfordert" : "Termine erfordern"} Aufmerksamkeit` : ""}`;
  const html = mailHtml({
    titel: "Krankmeldung aus der App",
    absaetze: [`${esc(b.name)} hat sich über die App krank gemeldet: <b>${esc(zeitraum)}</b>.`],
    tabelle: termine.length ? {
      kopf: ["Termin", "Auftrag", "Art", "Ort"],
      zeilen: termine.map(({ d, ort }) => [esc(`${tag(d.date)} ${d.time ?? ""}`), esc(d.id), esc(`${d.art}${d.prio === "hoch" ? " · dringend" : ""}`), esc(ort ?? "")]),
    } : undefined,
    nachher: [termine.length
      ? "Die Termine stehen weiter im Plan und sind rot markiert. Bitte neu verteilen oder die Kunden informieren. N-Flow schreibt Kunden nicht von selbst an."
      : "In diesem Zeitraum sind keine Termine geplant."],
    gruss: "N-Flow",
    absender: VON_INFO(),
    firma: await firmaLaden(),
    intern: true,
  });
  const an = new Set<string>([service, ...chefs.map((c) => c.email)].filter(Boolean).map((x) => x.toLowerCase()));
  for (const adresse of an) {
    try { await mailSenden({ von: VON_INFO(), an: adresse, betreff, html, wichtig: true }); }
    catch (e) { console.error("Krankmeldung: Mail an", adresse, "fehlgeschlagen", e); }
  }
  await senden(await planerIds(), "krank", `Krankmeldung ${b.name}`, `${zeitraum}${termine.length ? ` · ${termine.length} Termine erfordern Aufmerksamkeit` : ""}`, "/buero/");
  await protokolliere(b.name, "Krankmeldung aus der App", `${zeitraum} · ${termine.length} Termine`);
}
