import type { FastifyInstance } from "fastify";
import { microsoftAktiv } from "./config.js";
import { sql } from "./db.js";
import { mailSenden } from "./mail.js";
import { VON_INFO, esc, firmaLaden, logoPng, mailHtml } from "./mailvorlage.js";
import { protokolliere } from "./protokoll.js";
import { plusTage, pruefen, sammlung } from "./pruefung.js";
import { senden as pushSenden } from "./push.js";
import { simUhr } from "./simulation.js";
import { brauche } from "./sitzung.js";

/**
 * Tages-, Wochen- und Monatsbericht für die Geschäftsführung.
 * Inhalt und Empfänger kommen aus Einstellungen › Benachrichtigungen (zyk).
 * Ausgelöst wird bisher von Hand im Büro (Vorschau und Senden), der Inhalt ist derselbe
 * wie später beim zeitgesteuerten Versand.
 */

type Daten = Record<string, unknown>;
export type BerichtArt = "tag" | "woche" | "monat";
const ARTEN: Record<BerichtArt, string> = { tag: "Tagesbericht", woche: "Wochenbericht", monat: "Monatsbericht" };

const zahl = (x: unknown) => Number(String(x ?? 0).replace(",", ".")) || 0;
const eur = (x: number) => x.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const std = (x: number) => x.toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " h";
const de = (tag: string) => `${tag.slice(8, 10)}.${tag.slice(5, 7)}.${tag.slice(0, 4)}`;
const heuteBerlin = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const werktage = (von: string, bis: string) => { let n = 0; for (let t = von; t <= bis; t = plusTage(t, 1)) { const g = new Date(t + "T12:00Z").getUTCDay(); if (g && g !== 6) n++; } return n; };
function kw(tag: string) { const d = new Date(tag + "T12:00Z"); d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)); const j = new Date(Date.UTC(d.getUTCFullYear(), 0, 4)); return 1 + Math.round(((d.getTime() - j.getTime()) / 864e5 - 3 + ((j.getUTCDay() + 6) % 7)) / 7); }

export function zeitraum(art: BerichtArt, vorher: boolean, heute = heuteBerlin()): { von: string; bis: string; titel: string } {
  if (art === "tag") { const t = vorher ? plusTage(heute, -1) : heute; return { von: t, bis: t, titel: `Tagesbericht ${de(t)}` }; }
  if (art === "woche") {
    const g = (new Date(heute + "T12:00Z").getUTCDay() + 6) % 7;
    const mo = plusTage(heute, -g - (vorher ? 7 : 0));
    return { von: mo, bis: plusTage(mo, 6), titel: `Wochenbericht KW ${kw(mo)} (${de(mo).slice(0, 6)}–${de(plusTage(mo, 6))})` };
  }
  const d = new Date(heute.slice(0, 7) + "-01T12:00Z");
  if (vorher) d.setUTCMonth(d.getUTCMonth() - 1);
  const von = d.toISOString().slice(0, 10); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0);
  const bis = d.toISOString().slice(0, 10);
  return { von, bis, titel: `Monatsbericht ${new Date(von + "T12:00Z").toLocaleDateString("de-DE", { month: "long", year: "numeric", timeZone: "UTC" })}` };
}

async function einstellung(): Promise<{ inh: Record<string, boolean>; empf: Record<string, boolean> }> {
  const [z] = await sql<{ daten: Daten }[]>`select daten from daten where sammlung = 'einstellungen' and id = 'allgemein' and not geloescht`;
  const zyk = ((z?.daten?.zyk ?? {}) as Daten);
  const inh = { einsatz: true, umsatz: true, op: true, wartung: true, auslast: true, warn: true, ...((zyk.inh ?? {}) as Record<string, boolean>) };
  return { inh, empf: (zyk.empf ?? {}) as Record<string, boolean> };
}

export async function berichtBauen(art: BerichtArt, vorher = false, sim = false) {
  const uhr = sim ? simUhr() : null;
  const heute = uhr?.tag ?? heuteBerlin(), { von, bis, titel } = zeitraum(art, vorher, heute), { inh } = await einstellung();
  const im = (t: unknown) => { const s = String(t ?? ""); return s >= von && s <= bis; };
  const [auf, ber, re, anl, er, best, team, abw] = await Promise.all([
    sammlung("auftraege"), sammlung("berichte"), sammlung("rechnungen"), sammlung("anlagen"), sammlung("eingangsrechnungen"), sammlung("bestellungen"),
    sql<{ id: string; name: string; wochenstunden: number }[]>`select id::text, name, wochenstunden::float from mitarbeiter where aktiv and not gesperrt and einplanbar order by name`,
    sammlung("abwesenheiten"),
  ]);
  const fakten: [string, string][] = [], absaetze: string[] = [], nachher: string[] = [];
  let tabelle: { kopf: string[]; zeilen: string[][]; rechts?: number[] } | undefined;
  const auf2 = auf.filter((o) => im(o.date));

  if (inh.einsatz) {
    const erl = ber.filter((b) => im(b.datum)).length, gepl = auf2.filter((o) => o.status === "geplant").length;
    const stoer = auf.filter((o) => o.art === "Störung" && (im(o.date) || im(String(o.eingang ?? o._erstellt ?? "").slice(0, 10)))).length;
    const offen = auf.filter((o) => o.status === "offen").length;
    fakten.push(["Einsätze", esc(`${erl} erledigt · ${gepl} noch geplant · ${stoer} Störungen`)], ["Noch einzuplanen", esc(`${offen} Aufträge ohne Termin`)]);
  }
  if (inh.umsatz) {
    const L = re.filter((r) => im(r.datum)), netto = L.reduce((s, r) => s + zahl(r.netto), 0);
    fakten.push(["Umsatz", esc(`${eur(netto)} netto aus ${L.length} Rechnung${L.length === 1 ? "" : "en"}`)]);
    if (art === "monat") {
      const ek = er.filter((r) => im(r.reDatum)).reduce((s, r) => s + zahl(r.netto), 0);
      fakten.push(["Rohergebnis", esc(`${eur(netto - ek)} (Umsatz minus ${eur(ek)} Eingangsrechnungen)`)]);
    }
  }
  if (inh.op) {
    const L = re.filter((r) => r.status === "offen"), ueber = L.filter((r) => String(r.datum) < plusTage(heute, -14));
    fakten.push(["Offene Posten", esc(`${eur(L.reduce((s, r) => s + zahl(r.brutto), 0))} brutto · ${L.length} Rechnungen, davon ${ueber.length} über 14 Tage`)]);
    const eb = best.filter((o) => ["gesendet", "bestaetigt", "teil"].includes(String(o.status))).length, ep = er.filter((r) => ["neu", "zug", "pruef"].includes(String(r.status))).length;
    fakten.push(["Einkauf", esc(`${eb} Bestellungen unterwegs · ${ep} Eingangsrechnungen in Prüfung`)]);
  }
  if (inh.wartung) {
    const V = anl.filter((a) => a.vertrag), jahr = heute.slice(0, 4) + "-01-01";
    const ok = V.filter((a) => ber.some((b) => b.nv === a.nv && b.art === "Wartung" && String(b.datum) >= jahr) || String(a.letzte ?? "") >= jahr
      || auf.some((o) => o.nv === a.nv && o.art === "Wartung" && ["offen", "geplant"].includes(String(o.status)))).length;
    fakten.push([`Wartungsquote ${heute.slice(0, 4)}`, esc(V.length ? `${ok} von ${V.length} Verträgen erledigt oder terminiert (${Math.round((ok / V.length) * 100)} %)` : "keine Wartungsverträge")]);
  }
  if (inh.auslast && team.length) {
    const tage = Math.max(1, werktage(von, bis));
    tabelle = {
      kopf: ["Monteur", "Verplant", "Soll", "Auslastung"], rechts: [1, 2, 3],
      zeilen: team.map((t) => {
        const h = auf2.filter((o) => o.tech === t.id && ["geplant", "erledigt"].includes(String(o.status))).reduce((s, o) => s + zahl(o.dauer), 0);
        // Urlaub und Krankheit senken das Soll: wer nicht da ist, kann nicht ausgelastet sein
        const weg = abw.filter((x) => x.tech === t.id && x.status === "genehmigt" && ["Urlaub", "Krank"].includes(String(x.art)))
          .reduce((s, x) => { const v = String(x.von) > von ? String(x.von) : von, b = String(x.bis || x.von) < bis ? String(x.bis || x.von) : bis; return v <= b ? s + werktage(v, b) : s; }, 0);
        const soll = (t.wochenstunden || 40) / 5 * Math.max(0, tage - weg);
        if (soll <= 0) return [esc(t.name), std(h), "abwesend", "–"];
        return [esc(t.name), std(h), std(soll), `${Math.round((h / soll) * 100)} %`];
      }),
    };
  }
  if (inh.warn) {
    const B = await pruefen(heute, uhr?.abs ?? Date.parse(heute + "T00:00Z") / 60000 + 12 * 60);
    if (B.length) {
      nachher.push(`<b>Warnungen (${B.length})</b>`);
      for (const b of B.slice(0, 8)) nachher.push(`${b.stufe === "hoch" ? "●" : "○"} ${esc(b.art)}: ${esc(b.text)}`);
      if (B.length > 8) nachher.push(esc(`… und ${B.length - 8} weitere. Alle stehen im Büro unter Administration › Simulation und Prüfung.`));
    } else nachher.push("Keine Warnungen.");
  }
  const simAnzahl = [...auf, ...ber, ...re].filter((d) => d.sim).length;
  absaetze.push(esc(`Der Stand für den Zeitraum ${de(von)} bis ${de(bis)}, erstellt am ${de(heute)}${uhr ? " (Uhr der Simulation)" : ""}.`));
  if (simAnzahl) absaetze.push(`<b style="color:#C2510B">Enthält ${simAnzahl} simulierte Datensätze aus der Testumgebung.</b>`);
  if (!fakten.length && !tabelle) absaetze.push("In den Einstellungen sind keine Inhalte für den Bericht ausgewählt.");
  const html = mailHtml({ titel, absaetze, fakten, tabelle, nachher, gruss: "N-Flow", absender: VON_INFO(), firma: await firmaLaden(), intern: true });
  const kurz = fakten.slice(0, 2).map(([k, v]) => `${k}: ${v.replace(/&[a-z#0-9]+;/g, " ")}`).join(" · ");
  return { titel, html, kurz, von, bis };
}

export async function zykBerichtRouten(app: FastifyInstance): Promise<void> {
  app.get<{ Params: { art: string }; Querystring: { vorher?: string; sim?: string } }>("/api/zykbericht/:art", { preHandler: brauche("admin") }, async (anfrage, antwort) => {
    const art = anfrage.params.art as BerichtArt;
    if (!(art in ARTEN)) return antwort.code(404).send({ fehler: "Unbekannter Bericht." });
    const b = await berichtBauen(art, anfrage.query.vorher === "1", anfrage.query.sim === "1");
    const { empf } = await einstellung();
    const ids = Object.keys(empf).filter((k) => empf[k]);
    const leute = ids.length ? await sql<{ id: string; name: string; email: string }[]>`select id::text, name, email from mitarbeiter where id::text in ${sql(ids)} and aktiv` : [];
    // In der Vorschau steht das Logo direkt im HTML, in der Mail hängt es als eingebettetes Bild an
    const logo = logoPng();
    const html = logo ? b.html.replace("cid:novislogo", "data:image/png;base64," + logo.toString("base64")) : b.html;
    return { ...b, html, empfaenger: leute, microsoft: microsoftAktiv, simUhr: simUhr()?.tag ?? null };
  });

  app.post<{ Params: { art: string }; Body: { vorher?: boolean; nurIch?: boolean; sim?: boolean } }>("/api/zykbericht/:art/senden", { preHandler: brauche("admin") }, async (anfrage, antwort) => {
    const art = anfrage.params.art as BerichtArt;
    if (!(art in ARTEN)) return antwort.code(404).send({ fehler: "Unbekannter Bericht." });
    const ich = anfrage.benutzer!;
    const b = await berichtBauen(art, Boolean(anfrage.body?.vorher), Boolean(anfrage.body?.sim));
    const { empf } = await einstellung();
    const ids = Object.keys(empf).filter((k) => empf[k]);
    let leute: { id: string; name: string; email: string }[] = !anfrage.body?.nurIch && ids.length
      ? await sql<{ id: string; name: string; email: string }[]>`select id::text, name, email from mitarbeiter where id::text in ${sql(ids)} and aktiv and not gesperrt`.then((z) => [...z])
      : [];
    const ersatz = !leute.length;
    if (ersatz) leute = [{ id: ich.id, name: ich.name, email: ich.email }];
    const ergebnis = [];
    for (const p of leute) {
      let mail = "nicht eingerichtet";
      if (microsoftAktiv && p.email) {
        try { await mailSenden({ von: VON_INFO(), an: p.email, betreff: `N-Flow · ${b.titel}`, html: b.html }); mail = "gesendet"; }
        catch (e) { mail = "Fehler: " + (e as Error).message; }
      } else if (!p.email) mail = "keine E-Mail-Adresse";
      ergebnis.push({ name: p.name, email: p.email, mail });
    }
    await pushSenden(leute.map((p) => p.id), "berichte", b.titel, b.kurz || "Bericht ist da", `/buero/#zyk=${art}`);
    await protokolliere(ich.name, `${ARTEN[art]} von Hand gesendet`, `${b.titel} an ${leute.map((p) => p.name).join(", ")}`);
    return { titel: b.titel, ergebnis, ersatz };
  });
}
