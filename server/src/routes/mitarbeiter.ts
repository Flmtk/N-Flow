import type { FastifyInstance, FastifyRequest } from "fastify";
import { sql } from "../db.js";
import { protokolliere } from "../protokoll.js";
import { darf, ROLLEN, type Rolle } from "../rechte.js";
import { brauche } from "../sitzung.js";

export const QUALIFIKATIONEN = ["Gas", "Öl", "Brenner", "Wärmepumpe", "Kältemittel (F-Gase)", "Elektro (EFKffT)"];

interface Eingabe {
  name?: string;
  email?: string;
  rolle?: Rolle;
  kuerzel?: string;
  telefon?: string;
  standort?: string;
  einsatzgebiet?: string;
  wochenstunden?: number;
  selbstkosten?: number | null;
  qualifikationen?: string[];
  farbe?: number;
  eintritt?: string | null;
  aktiv?: boolean;
  grenzen?: Grenzen;
  /** Wiegesystem Kälte. Nur mit dem Recht „Administration“ änderbar. */
  kaelte?: boolean;
  /** Im Außendienst einplanbar: Plantafel, Qualifikationen, Wartungspool. Unabhängig von der Rolle. */
  einplanbar?: boolean;
  /** Bekommt die Krankmeldung aus der App. Leer = Geschäftsführung. */
  vorgesetzter?: string | null;
}

/** Obergrenzen je Person in Euro. null oder 0 heißt: Vorgabe aus Einkauf > Einstellungen. */
export interface Grenzen { bedarf?: number | null; bestellung?: number | null; freigabe?: number | null }
const GRENZ_FELDER = ["bedarf", "bestellung", "freigabe"] as const;

function pruefe(e: Eingabe, neu: boolean): string | null {
  if (neu || e.name !== undefined) {
    if (!e.name || e.name.trim().split(/\s+/).length < 2) return "Bitte Vor- und Nachnamen eintragen.";
  }
  if (neu || e.email !== undefined) {
    if (!e.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e.email)) return "Bitte eine gültige E-Mail-Adresse eintragen.";
  }
  if (e.rolle !== undefined && !ROLLEN.includes(e.rolle)) return "Unbekannte Rolle.";
  if (e.kaelte !== undefined && typeof e.kaelte !== "boolean") return "Freischaltung Kälte bitte als ja oder nein.";
  if (e.einplanbar !== undefined && typeof e.einplanbar !== "boolean") return "Einplanbar bitte als ja oder nein.";
  if (e.vorgesetzter != null && !/^[0-9a-f-]{36}$/i.test(String(e.vorgesetzter))) return "Vorgesetzten bitte aus der Liste wählen.";
  if (e.qualifikationen?.some((q) => !QUALIFIKATIONEN.includes(q))) return "Unbekannte Qualifikation.";
  if (e.grenzen !== undefined) {
    if (typeof e.grenzen !== "object" || e.grenzen === null || Array.isArray(e.grenzen)) return "Obergrenzen konnten nicht gelesen werden.";
    if (Object.keys(e.grenzen).some((k) => !GRENZ_FELDER.includes(k as (typeof GRENZ_FELDER)[number]))) return "Unbekannte Obergrenze.";
    for (const k of GRENZ_FELDER) {
      const v = e.grenzen[k];
      if (v == null) continue;
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return "Obergrenzen bitte als Betrag in Euro, 0 oder leer für die Vorgabe.";
    }
  }
  return null;
}

/**
 * Schutz der Geschäftsführung: Wer nur „Mitarbeiter verwalten“ darf, kann niemanden zur
 * Geschäftsführung machen, keine Zugänge der Geschäftsführung ändern, sperren oder abmelden
 * und die eigene Rolle nicht ändern. Sonst könnte er sich selbst alle Rechte geben.
 */
async function gfSchutz(anfrage: FastifyRequest, ziel: string | null, neueRolle?: string): Promise<string | null> {
  const b = anfrage.benutzer!;
  if (await darf(b.rolle, "admin")) return null;
  if (neueRolle === "Geschäftsführung") return "Zur Geschäftsführung macht nur die Administration.";
  if (ziel) {
    if (ziel === b.id && neueRolle !== undefined && neueRolle !== b.rolle) return "Die eigene Rolle ändert nur die Administration.";
    const [m] = await sql<{ rolle: string }[]>`select rolle from mitarbeiter where id::text = ${ziel}`;
    if (m?.rolle === "Geschäftsführung") return "Zugänge der Geschäftsführung ändert nur die Administration.";
  }
  return null;
}

const SPALTEN = sql`id, kuerzel, name, email, rolle, telefon, standort, einsatzgebiet, wochenstunden::float,
  selbstkosten::float, qualifikationen, farbe, eintritt, aktiv, gesperrt, letzte_anmeldung, grenzen, kaelte, einplanbar, vorgesetzter`;

export async function mitarbeiterRouten(app: FastifyInstance): Promise<void> {
  app.get("/api/mitarbeiter", { preHandler: brauche("mitarbeiter") }, async () => ({
    mitarbeiter: await sql`select ${SPALTEN} from mitarbeiter order by aktiv desc, rolle, name`,
    qualifikationen: QUALIFIKATIONEN,
    rollen: ROLLEN,
  }));

  app.post<{ Body: Eingabe }>("/api/mitarbeiter", { preHandler: brauche("mitarbeiter") }, async (anfrage, antwort) => {
    const e = anfrage.body ?? {};
    const fehler = pruefe(e, true);
    if (fehler) return antwort.code(400).send({ fehler });
    const schutz = await gfSchutz(anfrage, null, e.rolle);
    if (schutz) return antwort.code(403).send({ fehler: schutz });
    const name = e.name!.trim();
    const kuerzel = (e.kuerzel || name.split(/\s+/).map((t) => t[0]).join("").slice(0, 2)).toUpperCase();
    try {
      const [m] = await sql`
        insert into mitarbeiter (kuerzel, name, email, rolle, telefon, standort, einsatzgebiet, wochenstunden,
          selbstkosten, qualifikationen, farbe, eintritt, einplanbar)
        values (${kuerzel}, ${name}, ${e.email!.trim().toLowerCase()}, ${e.rolle ?? "Monteur"}, ${e.telefon ?? ""},
          ${e.standort ?? "Biebergemünd"}, ${e.einsatzgebiet ?? ""}, ${e.wochenstunden ?? 40}, ${e.selbstkosten ?? null},
          ${e.qualifikationen ?? []}, ${e.farbe ?? 1}, ${e.eintritt || null},
          ${e.einplanbar ?? (e.rolle ?? "Monteur") === "Monteur"})
        returning ${SPALTEN}`;
      await protokolliere(anfrage.benutzer!.name, "Mitarbeiter angelegt", `${name}, ${m.rolle}`);
      return m;
    } catch (err: unknown) {
      if ((err as { code?: string }).code === "23505") {
        return antwort.code(409).send({ fehler: "Diese E-Mail-Adresse ist schon vergeben." });
      }
      throw err;
    }
  });

  app.patch<{ Params: { id: string }; Body: Eingabe }>(
    "/api/mitarbeiter/:id",
    { preHandler: brauche("mitarbeiter") },
    async (anfrage, antwort) => {
      const e = anfrage.body ?? {};
      const fehler = pruefe(e, false);
      if (fehler) return antwort.code(400).send({ fehler });
      const schutz = await gfSchutz(anfrage, anfrage.params.id, e.rolle);
      if (schutz) return antwort.code(403).send({ fehler: schutz });
      if (e.kaelte !== undefined && !(await darf(anfrage.benutzer!.rolle, "admin"))) {
        return antwort.code(403).send({ fehler: "Das Wiegesystem Kälte schaltet nur die Administration frei." });
      }
      if (anfrage.params.id === anfrage.benutzer!.id && e.rolle && e.rolle !== "Geschäftsführung" && anfrage.benutzer!.rolle === "Geschäftsführung") {
        return antwort.code(400).send({ fehler: "Die eigene Rolle als Geschäftsführung kann man nicht selbst herabsetzen." });
      }
      const erlaubt = ["name", "email", "rolle", "kuerzel", "telefon", "standort", "einsatzgebiet", "wochenstunden",
        "selbstkosten", "qualifikationen", "farbe", "eintritt", "aktiv", "grenzen", "kaelte", "einplanbar", "vorgesetzter"] as const;
      const werte: Record<string, unknown> = {};
      for (const k of erlaubt) {
        if (e[k] === undefined) continue;
        werte[k] = k === "email" ? String(e[k]).toLowerCase() : k === "grenzen" ? sql.json(e.grenzen as never) : e[k];
      }
      if (!Object.keys(werte).length) return antwort.code(400).send({ fehler: "Keine Änderungen." });
      const [m] = await sql`
        update mitarbeiter set ${sql(werte)}, geaendert_am = now() where id = ${anfrage.params.id}
        returning ${SPALTEN}`;
      if (!m) return antwort.code(404).send({ fehler: "Mitarbeiter nicht gefunden." });
      await protokolliere(anfrage.benutzer!.name, "Mitarbeiter bearbeitet", `${m.name}: ${Object.keys(werte).join(", ")}`);
      if (e.kaelte !== undefined) {
        await protokolliere(anfrage.benutzer!.name, e.kaelte ? "Wiegesystem Kälte freigeschaltet" : "Wiegesystem Kälte entzogen", m.name);
      }
      if (e.einplanbar !== undefined) {
        await protokolliere(anfrage.benutzer!.name, e.einplanbar ? "Im Außendienst einplanbar" : "Nicht mehr im Außendienst einplanbar", m.name);
      }
      return m;
    },
  );

  /** Sperren wirkt sofort: alle Sitzungen der Person werden beendet. */
  app.post<{ Params: { id: string }; Body: { gesperrt: boolean } }>(
    "/api/mitarbeiter/:id/sperre",
    { preHandler: brauche("mitarbeiter") },
    async (anfrage, antwort) => {
      if (anfrage.params.id === anfrage.benutzer!.id) return antwort.code(400).send({ fehler: "Den eigenen Zugang kann man nicht sperren." });
      const schutz = await gfSchutz(anfrage, anfrage.params.id);
      if (schutz) return antwort.code(403).send({ fehler: schutz });
      const gesperrt = Boolean(anfrage.body?.gesperrt);
      const [m] = await sql<{ name: string }[]>`
        update mitarbeiter set gesperrt = ${gesperrt}, geaendert_am = now() where id = ${anfrage.params.id} returning name`;
      if (!m) return antwort.code(404).send({ fehler: "Mitarbeiter nicht gefunden." });
      if (gesperrt) await sql`delete from sitzungen where mitarbeiter_id = ${anfrage.params.id}`;
      await protokolliere(anfrage.benutzer!.name, gesperrt ? "Zugang gesperrt" : "Zugang entsperrt", m.name);
      return { ok: true };
    },
  );

  /** Alle Anmeldungen beenden, z. B. nach Verlust des Handys. Die Person meldet sich neu an. */
  app.post<{ Params: { id: string } }>("/api/mitarbeiter/:id/abmelden", { preHandler: brauche("mitarbeiter") }, async (anfrage, antwort) => {
    if (anfrage.params.id !== anfrage.benutzer!.id) {
      const schutz = await gfSchutz(anfrage, anfrage.params.id);
      if (schutz) return antwort.code(403).send({ fehler: schutz });
    }
    const r = await sql`delete from sitzungen where mitarbeiter_id = ${anfrage.params.id}`;
    const [m] = await sql<{ name: string }[]>`select name from mitarbeiter where id = ${anfrage.params.id}`;
    await protokolliere(anfrage.benutzer!.name, "Anmeldungen beendet", `${m?.name ?? anfrage.params.id}: ${r.count} Geräte`);
    return { ok: true, geraete: r.count };
  });

  /** Austritt: Zugang sperren, Wartungspool übergeben, künftige Termine zurück nach „Einzuplanen“. */
  app.post<{ Params: { id: string }; Body: { uebergabeAn?: string | null } }>(
    "/api/mitarbeiter/:id/austritt",
    { preHandler: brauche("mitarbeiter") },
    async (anfrage, antwort) => {
      const id = anfrage.params.id;
      if (id === anfrage.benutzer!.id) return antwort.code(400).send({ fehler: "Den eigenen Austritt kann man nicht selbst eintragen." });
      const schutz = await gfSchutz(anfrage, id);
      if (schutz) return antwort.code(403).send({ fehler: schutz });
      const an = anfrage.body?.uebergabeAn || null;
      const ergebnis = await sql.begin(async (tx) => {
        const [m] = await tx<{ name: string }[]>`
          update mitarbeiter set aktiv = false, gesperrt = true, geaendert_am = now() where id = ${id} returning name`;
        if (!m) return null;
        const pool = await tx`
          update daten set daten = jsonb_set(daten, '{betreuer}', coalesce(to_jsonb(${an}::text), 'null'::jsonb)),
            version = version + 1, geaendert_am = clock_timestamp(), geaendert_von = ${anfrage.benutzer!.name}
          where sammlung = 'anlagen' and not geloescht and daten->>'betreuer' = ${id}`;
        const termine = await tx`
          update daten set daten = daten || '{"tech": null, "date": null, "time": null, "status": "offen"}'::jsonb,
            version = version + 1, geaendert_am = clock_timestamp(), geaendert_von = ${anfrage.benutzer!.name}
          where sammlung = 'auftraege' and not geloescht and daten->>'tech' = ${id}
            and daten->>'status' = 'geplant' and daten->>'date' >= to_char(current_date, 'YYYY-MM-DD')`;
        await tx`delete from sitzungen where mitarbeiter_id = ${id}`;
        return { name: m.name, anlagen: pool.count, termine: termine.count };
      });
      if (!ergebnis) return antwort.code(404).send({ fehler: "Mitarbeiter nicht gefunden." });
      let ziel = "ohne Monteur";
      if (an) {
        const [z] = await sql<{ name: string }[]>`select name from mitarbeiter where id = ${an}`;
        ziel = z ? `an ${z.name}` : ziel;
      }
      await protokolliere(anfrage.benutzer!.name, "Austritt",
        `${ergebnis.name}: Zugang gesperrt, ${ergebnis.anlagen} Anlagen ${ziel}, ${ergebnis.termine} Termine zurück in Einzuplanen`);
      return ergebnis;
    },
  );
}
