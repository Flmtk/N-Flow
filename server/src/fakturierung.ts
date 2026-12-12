/*
 * Ausgangsrechnungen: Entwurf › Festschreiben › (Storno).
 *
 * Ein Entwurf (Sammlung „rechnungsentwuerfe“) ist frei änderbar und hat noch keine Nummer.
 * Erst „Festschreiben“ zieht die RE-Nummer, damit der Nummernkreis lückenlos bleibt, und sperrt
 * die Rechnung. Korrigiert wird danach nur noch mit einer Stornorechnung: eigene Nummer,
 * Minusbeträge, Verweis auf die Originalrechnung. Der Bericht steht danach wieder zur Abrechnung.
 */
import type { FastifyInstance } from "fastify";
import { sql } from "./db.js";
import { nachSpeichernAblage } from "./ablage.js";
import { einsatzAbrechnen } from "./leihgeraete.js";
import { protokolliere } from "./protokoll.js";
import { nummernZiehen } from "./routes/daten.js";
import { brauche, type Benutzer } from "./sitzung.js";

type Daten = Record<string, unknown>;

const zahl = (x: unknown) => {
  const n = Number(String(x ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};
const r2 = (x: number) => Math.round(x * 100) / 100;
const eur = (x: number) => r2(x).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const heute = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const wer = (b: Benutzer) => ({ von: b.id, name: b.name, zeit: new Date().toISOString() });
const nein = (text: string, code = 409) => Object.assign(new Error(text), { code });

/** Feste Felder einer Rechnung. Nach dem Festschreiben ändert sie niemand mehr über /api/daten. */
export const RECHNUNG_FEST = ["re", "sb", "nv", "datum", "leist", "L", "netto", "ust", "brutto", "az", "km", "art", "bezug", "storno", "grund", "text", "erstellt"] as const;

/** Positionen prüfen und Summen rechnen. Gibt Fehler in Klartext zurück. */
export function entwurfPruefen(e: Daten): { fehler: string[]; L: Daten[]; netto: number; ust: number; brutto: number } {
  const f: string[] = [];
  const L = ((e.L ?? []) as Daten[]).map((l) => ({ ...l, menge: zahl(l.menge), ep: zahl(l.ep) }) as Daten & { menge: number; ep: number });
  if (!String(e.nv ?? "").trim()) f.push("Anlage");
  if (!L.length) f.push("mindestens eine Position");
  L.forEach((l, i) => {
    const n = `Position ${i + 1}`;
    if (!String(l.bez ?? "").trim()) f.push(`${n}: Bezeichnung`);
    if (!Number.isFinite(l.menge) || l.menge === 0) f.push(`${n}: Menge`);
    if (!Number.isFinite(l.ep)) f.push(`${n}: Einzelpreis`);
    else if (l.ep === 0 && l.ohnePreis) f.push(`${n}: Preis fehlt`);
  });
  const netto = r2(L.reduce((s, l) => s + (Number.isFinite(l.menge * l.ep) ? l.menge * l.ep : 0), 0));
  if (L.length && netto <= 0) f.push("Rechnungsbetrag über 0 €");
  const ust = r2(netto * 0.19);
  return { fehler: f, L, netto, ust, brutto: r2(netto + ust) };
}

async function lade(s: string, id: string, db: typeof sql = sql): Promise<Daten | null> {
  const [z] = await db<{ d: Daten }[]>`select daten as d from daten where sammlung = ${s} and id = ${id} and not geloescht`;
  return z?.d ?? null;
}

async function schreibe(db: typeof sql, s: string, id: string, d: Daten, b: Benutzer): Promise<void> {
  await db`insert into daten (sammlung, id, daten, geaendert_von) values (${s}, ${id}, ${db.json(d as never)}, ${b.name})
    on conflict (sammlung, id) do update set daten = excluded.daten, version = daten.version + 1, geloescht = false,
      geaendert_am = clock_timestamp(), geaendert_von = excluded.geaendert_von`;
}

async function teilAendern(db: typeof sql, s: string, id: string, teil: Daten, b: Benutzer): Promise<void> {
  await db`update daten set daten = daten || ${db.json(teil as never)}, version = version + 1,
    geaendert_am = clock_timestamp(), geaendert_von = ${b.name} where sammlung = ${s} and id = ${id}`;
}

/** Leihgeräte-Einsätze, die auf den Positionen einer Rechnung stehen: Gerät › Einsatz-IDs. */
function leihAus(L: Daten[]): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const l of L) {
    const x = l.leih as Daten | undefined;
    if (!x?.g || !x?.e) continue;
    const g = String(x.g), e = String(x.e);
    m.set(g, [...new Set([...(m.get(g) ?? []), e])]);
  }
  return m;
}

export async function fakturierungRouten(app: FastifyInstance): Promise<void> {
  const antwort = (fn: (b: Benutzer, body: Daten, p: Daten) => Promise<Daten>) =>
    async (anfrage: { benutzer?: Benutzer; body?: unknown; params?: unknown }, res: { code: (n: number) => { send: (x: unknown) => unknown } }) => {
      try {
        return await fn(anfrage.benutzer!, (anfrage.body ?? {}) as Daten, (anfrage.params ?? {}) as Daten);
      } catch (e) {
        const c = (e as { code?: unknown }).code;
        if (typeof c === "number") return res.code(c).send({ fehler: (e as Error).message });
        throw e;
      }
    };

  /** Entwurf festschreiben: Nummer ziehen, Rechnung anlegen, Entwurf löschen, Bericht abrechnen. */
  app.post("/api/rechnungen/festschreiben", { preHandler: brauche("rechnungen") }, antwort(async (b, body) => {
    const eid = String(body.entwurf ?? "");
    const erg = await sql.begin(async (tx) => {
      const [z] = await tx<{ d: Daten }[]>`select daten as d from daten where sammlung = 'rechnungsentwuerfe' and id = ${eid} and not geloescht for update`;
      if (!z) throw nein("Den Entwurf gibt es nicht mehr. Vielleicht wurde er schon festgeschrieben.", 404);
      const e = z.d;
      const p = entwurfPruefen(e);
      if (p.fehler.length) throw nein("Es fehlt noch: " + p.fehler.join(", "), 400);
      if (!(await lade("anlagen", String(e.nv), tx))) throw nein("Die Anlage " + String(e.nv) + " gibt es nicht.", 400);
      const sb = String(e.sb ?? "");
      if (sb) {
        const ber = await lade("berichte", sb, tx);
        if (!ber) throw nein("Den Bericht " + sb + " gibt es nicht.", 400);
        if (ber.status === "abgerechnet" && ber.re) throw nein(`Der Bericht ${sb} ist schon mit ${String(ber.re)} abgerechnet.`);
      }
      const datum = /^\d{4}-\d{2}-\d{2}$/.test(String(e.datum ?? "")) ? String(e.datum) : heute();
      const [re] = await nummernZiehen("RE", 1, tx);
      const r: Daten = {
        re, sb: sb || null, nv: String(e.nv), datum, leist: e.leist ?? datum, status: "offen",
        az: e.az ?? null, km: e.km ?? null, text: String(e.text ?? "").trim() || null,
        L: p.L, netto: p.netto, ust: p.ust, brutto: p.brutto, entwurf: eid, erstellt: wer(b),
      };
      await schreibe(tx, "rechnungen", re, r, b);
      await tx`update daten set geloescht = true, version = version + 1, geaendert_am = clock_timestamp(), geaendert_von = ${b.name}
        where sammlung = 'rechnungsentwuerfe' and id = ${eid}`;
      if (sb) await teilAendern(tx, "berichte", sb, { status: "abgerechnet", re }, b);
      for (const [g, ids] of leihAus(p.L)) await einsatzAbrechnen(g, ids, re, null, tx);
      return r;
    });
    await protokolliere(b.name, "Rechnung festgeschrieben", `${String(erg.re)} · ${eur(Number(erg.brutto))} brutto${erg.sb ? " · aus " + String(erg.sb) : ""}`);
    void nachSpeichernAblage("rechnungen", String(erg.re), null, erg);
    return { ok: true, rechnung: erg };
  }));

  /** Storno: Stornorechnung mit eigener Nummer und Minusbeträgen, Original gesperrt, Bericht wieder offen. */
  app.post("/api/rechnungen/:re/storno", { preHandler: brauche("rechnungen") }, antwort(async (b, body, p) => {
    const re = String(p.re ?? "");
    const grund = String(body.grund ?? "").trim();
    if (grund.length < 4) throw nein("Bitte den Grund für den Storno eintragen.", 400);
    const erg = await sql.begin(async (tx) => {
      const [z] = await tx<{ d: Daten }[]>`select daten as d from daten where sammlung = 'rechnungen' and id = ${re} and not geloescht for update`;
      if (!z) throw nein("Die Rechnung " + re + " gibt es nicht.", 404);
      const r = z.d;
      if (r.art === "storno") throw nein("Eine Stornorechnung wird nicht storniert.");
      if (r.status === "storniert") throw nein(`Die Rechnung ist schon storniert (${String((r.storno as Daten | undefined)?.re ?? "")}).`);
      const [nr] = await nummernZiehen("RE", 1, tx);
      const L = ((r.L ?? []) as Daten[]).map((l) => ({ ...l, menge: -(Number(l.menge) || 0) }));
      const s: Daten = {
        re: nr, art: "storno", bezug: re, sb: r.sb ?? null, nv: r.nv, datum: heute(), leist: r.leist ?? r.datum, status: "storno",
        L, netto: -(Number(r.netto) || 0), ust: -(Number(r.ust) || 0), brutto: -(Number(r.brutto) || 0),
        grund, warBezahlt: r.status === "bezahlt", erstellt: wer(b),
      };
      await schreibe(tx, "rechnungen", nr, s, b);
      await teilAendern(tx, "rechnungen", re, { status: "storniert", statusVorher: r.status ?? null, storno: { re: nr, grund, ...wer(b) } }, b);
      const sb = String(r.sb ?? "");
      if (sb) {
        const ber = await lade("berichte", sb, tx);
        if (ber && String(ber.re ?? "") === re) {
          await teilAendern(tx, "berichte", sb, { status: "geprüft", re: null, reStorniert: [...((ber.reStorniert ?? []) as string[]), re] }, b);
        }
      }
      for (const [g, ids] of leihAus((r.L ?? []) as Daten[])) await einsatzAbrechnen(g, ids, null, re, tx);
      return { s, r };
    });
    await protokolliere(b.name, "Rechnung storniert", `${re} durch ${String(erg.s.re)} · ${eur(Number(erg.r.brutto))} brutto · Grund: ${grund}`);
    void nachSpeichernAblage("rechnungen", String(erg.s.re), null, erg.s);
    return { ok: true, storno: erg.s };
  }));
}
