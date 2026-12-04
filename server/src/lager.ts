import { sql } from "./db.js";
import { mailSenden } from "./mail.js";
import { EINKAUF, VON_INFO, esc, firmaLaden, mailHtml } from "./mailvorlage.js";
import { nummernZiehen } from "./routes/daten.js";
import { senden as pushSenden } from "./push.js";

/**
 * Fahrzeuglager: Jedes Fahrzeug hat einen Soll-Bestand (Artikel, Soll-Menge, Mindestmenge).
 * Verbucht ein Monteur im Servicebericht Material, wird es vom Bestand seines Fahrzeugs abgezogen.
 * Fällt ein Artikel auf oder unter die Mindestmenge, legt N-Flow eine Bedarfsmeldung (BM-…) für den
 * Fahrer an und schickt eine Mail an den Einkauf – einmal je Artikel, bis wieder aufgefüllt ist.
 * Die Meldung läuft dann denselben Weg wie jede andere: Büro macht daraus eine Bestellung oder
 * eine Kommission zum Abholen.
 */

type Daten = Record<string, unknown>;
interface SollPos { nr: string; menge: number; min?: number }
interface Lager { soll?: SollPos[]; bestand?: Record<string, number>; bestellt?: Record<string, string> }

function summe(liste: unknown): Record<string, number> {
  const s: Record<string, number> = {};
  for (const p of Array.isArray(liste) ? (liste as { nr?: string; menge?: unknown }[]) : []) {
    const m = Number(String(p.menge ?? 0).replace(",", "."));
    if (p.nr && m > 0) s[p.nr] = (s[p.nr] ?? 0) + m;
  }
  return s;
}

/** Bestand eines Artikels; ohne Eintrag gilt das Fahrzeug als voll bestückt (Soll-Menge). */
export const bestandVon = (l: Lager, p: SollPos) => (l.bestand && l.bestand[p.nr] != null ? Number(l.bestand[p.nr]) : Number(p.menge));
export const fehlt = (l: Lager) => (l.soll ?? []).filter((p) => bestandVon(l, p) <= Number(p.min ?? 0));

async function speichereLager(id: string, lager: Lager, wer: string) {
  await sql`update daten set daten = jsonb_set(daten, '{lager}', ${sql.json(lager as never)}),
    version = version + 1, geaendert_am = clock_timestamp(), geaendert_von = ${wer}
    where sammlung = 'fahrzeuge' and id = ${id}`;
}

/** Nach dem Speichern eines Berichts: Material vom Fahrzeug abbuchen (bei Änderungen nur die Differenz). */
export async function nachSpeichernLager(s: string, id: string, neu: Daten): Promise<void> {
  try {
    if (s === "fahrzeuge") { await nachbestellungPruefen(id, true); return; }
    if (s !== "berichte" || !neu.tech) return;
    const [fz] = await sql<{ id: string }[]>`select id from daten where sammlung = 'fahrzeuge' and not geloescht and daten->>'fahrer' = ${String(neu.tech)} limit 1`;
    if (!fz) return;
    const jetzt = summe(neu.materialListe);
    const [b] = await sql<{ fahrzeug: string; positionen: Record<string, number> }[]>`select fahrzeug, positionen from lager_buchungen where bericht = ${id}`;
    const vorher = b && b.fahrzeug === fz.id ? b.positionen : {};
    const diff: Record<string, number> = {};
    for (const nr of new Set([...Object.keys(jetzt), ...Object.keys(vorher)])) {
      const d = (jetzt[nr] ?? 0) - (vorher[nr] ?? 0);
      if (d) diff[nr] = d;
    }
    if (!Object.keys(diff).length) return;
    await sql.begin(async (tx) => {
      const [z] = await tx<{ d: Daten }[]>`select daten as d from daten where sammlung = 'fahrzeuge' and id = ${fz.id} for update`;
      const lager: Lager = { ...((z.d.lager ?? {}) as Lager) };
      lager.bestand = { ...(lager.bestand ?? {}) };
      for (const [nr, d] of Object.entries(diff)) {
        const p = (lager.soll ?? []).find((x) => x.nr === nr);
        if (!p) continue; // gehört nicht zum Fahrzeugsortiment
        lager.bestand[nr] = Math.max(0, Math.round((bestandVon(lager, p) - d) * 100) / 100);
      }
      await tx`update daten set daten = jsonb_set(daten, '{lager}', ${tx.json(lager as never)}),
        version = version + 1, geaendert_am = clock_timestamp(), geaendert_von = 'N-Flow Lager'
        where sammlung = 'fahrzeuge' and id = ${fz.id}`;
      await tx`insert into lager_buchungen (bericht, fahrzeug, positionen) values (${id}, ${fz.id}, ${tx.json(jetzt)})
        on conflict (bericht) do update set fahrzeug = excluded.fahrzeug, positionen = excluded.positionen, zeit = now()`;
    });
    await nachbestellungPruefen(fz.id, false);
  } catch (e) {
    console.error("Fahrzeuglager: Abbuchung fehlgeschlagen", e);
  }
}

/** Mail an den Einkauf für Artikel, die neu unter die Mindestmenge gefallen sind. */
export async function nachbestellungPruefen(fahrzeugId: string, nachHandaenderung: boolean): Promise<{ gesendet: number }> {
  const [z] = await sql<{ d: Daten }[]>`select daten as d from daten where sammlung = 'fahrzeuge' and id = ${fahrzeugId} and not geloescht`;
  if (!z) return { gesendet: 0 };
  const fz = z.d, lager: Lager = { ...((fz.lager ?? {}) as Lager) };
  const bestellt = { ...(lager.bestellt ?? {}) };
  let geaendert = false;
  // Wieder aufgefüllt? Dann darf später erneut gemeldet werden.
  for (const p of lager.soll ?? []) if (bestellt[p.nr] && bestandVon(lager, p) > Number(p.min ?? 0)) { delete bestellt[p.nr]; geaendert = true; }
  const alle = fehlt(lager), neu = alle.filter((p) => !bestellt[p.nr]);
  if (neu.length) {
    const artikel = await sql<{ nr: string; bez: string }[]>`select daten->>'nr' as nr, daten->>'bez' as bez from daten where sammlung = 'artikel' and not geloescht`;
    const bez = (nr: string) => artikel.find((a) => a.nr === nr)?.bez ?? "";
    const [m] = await sql<{ name: string }[]>`select name from mitarbeiter where id::text = ${String(fz.fahrer ?? "")}`;
    const bm = await bedarfAusLager(fz, alle, lager, bez);
    const zeilen = alle.map((p) => {
      const b = bestandVon(lager, p), nach = Math.max(0, Number(p.menge) - b);
      return [neu.includes(p) ? `<b style="color:#E9660F">neu</b>` : "", esc(p.nr), esc(bez(p.nr)), String(b), String(p.menge), `<b>${nach}</b>`];
    });
    const html = mailHtml({
      titel: `Nachbestellen für ${String(fz.kennzeichen ?? "Fahrzeug")}`, anrede: "Hallo Einkauf,",
      absaetze: [`im Fahrzeug <b>${esc(fz.kennzeichen ?? "")}</b> (${esc(fz.modell ?? "")}${m ? ", " + esc(m.name) : ""}) wird Material knapp. Bitte nachbestellen:`],
      tabelle: { kopf: ["", "Artikel", "Bezeichnung", "Bestand", "Soll", "Bestellen"], zeilen, rechts: [3, 4, 5] },
      nachher: [
        bm ? `In N-Flow liegt dazu die Bedarfsmeldung <b>${esc(bm)}</b>. Daraus wird im Büro mit einem Klick eine Bestellung oder eine Kommission zum Abholen.`
           : "Die Bedarfsmeldung konnte nicht angelegt werden; bitte im Büro von Hand bestellen.",
        "„neu“ = seit der letzten Meldung unter die Mindestmenge gefallen. Nach dem Auffüllen bitte in N-Flow unter Fahrzeuge › Lager „Aufgefüllt“ tippen.",
      ],
      gruss: "N-Flow", absender: VON_INFO(), firma: await firmaLaden(), intern: true,
    });
    try {
      await mailSenden({ von: VON_INFO(), an: EINKAUF(), betreff: `Nachbestellen: ${neu.length} Artikel für ${fz.kennzeichen ?? "Fahrzeug"}`, html });
      for (const p of neu) bestellt[p.nr] = new Date().toISOString();
      geaendert = true;
    } catch (e) {
      console.error("Nachbestellung: Mail fehlgeschlagen", (e as Error).message);
    }
  }
  if (geaendert) await speichereLager(fahrzeugId, { ...lager, bestellt }, nachHandaenderung ? "N-Flow Lager" : "N-Flow Lager");
  return { gesendet: neu.length };
}

/**
 * Bedarfsmeldung aus dem Fahrzeuglager. Sie gehört dem Fahrer, damit er sie in der App sieht
 * und ergänzen kann, solange das Büro sie nicht übernommen hat. Pro Fahrzeug bleibt es eine
 * offene Meldung: ist noch eine da, werden die Positionen nur aktualisiert.
 */
async function bedarfAusLager(
  fz: Daten,
  fehlende: SollPos[],
  lager: Lager,
  bez: (nr: string) => string,
): Promise<string | null> {
  const tech = String(fz.fahrer ?? "");
  if (!tech) return null;
  try {
    const positionen = fehlende.map((p) => ({
      nr: p.nr, bez: bez(p.nr), einheit: "Stk.",
      menge: Math.max(1, Math.round((Number(p.menge) - bestandVon(lager, p)) * 100) / 100),
    }));
    const [offen] = await sql<{ id: string }[]>`
      select id from daten where sammlung = 'bedarf' and not geloescht
        and daten->>'tech' = ${tech} and daten->>'status' in ('offen', 'gemeldet')
        and daten->>'quelle' = 'lager' and daten->>'ref' = ${String(fz.kennzeichen ?? fz.id)}
      order by id desc limit 1`;
    if (offen) {
      await sql`update daten set daten = daten || ${sql.json({ positionen } as never)},
        version = version + 1, geaendert_am = clock_timestamp(), geaendert_von = 'N-Flow Lager'
        where sammlung = 'bedarf' and id = ${offen.id}`;
      return offen.id;
    }
    const [nr] = await nummernZiehen("BM", 1);
    const daten: Daten = {
      nr, status: "gemeldet", quelle: "lager", tech,
      art: "fahrzeug", ref: String(fz.kennzeichen ?? fz.id),
      positionen, abholung: false, schaetzung: 0,
      bemerkung: `Automatisch aus dem Fahrzeuglager von ${String(fz.kennzeichen ?? "")}: Mindestmenge erreicht.`,
      erstellt: { von: null, name: "N-Flow Lager", zeit: new Date().toISOString() },
      gemeldet: { von: null, name: "N-Flow Lager", zeit: new Date().toISOString() },
      verlauf: [{ schritt: "Aus dem Fahrzeuglager angelegt", name: "N-Flow Lager", zeit: new Date().toISOString() }],
    };
    await sql`insert into daten (sammlung, id, daten, geaendert_von) values ('bedarf', ${nr}, ${sql.json(daten as never)}, 'N-Flow Lager')`;
    void pushSenden([tech], "lieferung", `Material wird knapp: ${String(fz.kennzeichen ?? "")}`,
      `${positionen.length} Artikel · Bedarfsmeldung ${nr} liegt beim Büro`, `/app/#bedarf=${encodeURIComponent(nr)}`);
    return nr;
  } catch (e) {
    console.error("Fahrzeuglager: Bedarfsmeldung fehlgeschlagen", (e as Error).message);
    return null;
  }
}
