import { config } from "./config.js";
import { sql } from "./db.js";
import { senden } from "./push.js";

/**
 * Wartungsfenster (z. B. Sonntag 19 Uhr):
 * - Die Ankündigung legt das Büro in Administration › System an (einstellungen/allgemein.wartung).
 *   Die Push-Nachricht dazu verschickt push.ts beim Speichern.
 * - Am Wartungstag drei Stunden vorher eine Erinnerung an alle.
 * - Nach dem Neustart erkennt der Server an der Version, dass ein Update installiert wurde,
 *   nimmt die Ankündigung zurück und legt „update“ an. Büro und App zeigen daraufhin einmal
 *   „Update erfolgreich installiert“, mit dem Text aus der Ankündigung.
 */

type Daten = Record<string, unknown>;
interface Wartung { aktiv?: boolean; datum?: string; zeit?: string; text?: string }

const tag = (d = new Date()) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const uhr = (d = new Date()) => d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

async function allgemein(): Promise<Daten> {
  const [z] = await sql<{ daten: Daten }[]>`select daten from daten where sammlung = 'einstellungen' and id = 'allgemein'`;
  return z?.daten ?? {};
}

async function setzen(teil: Daten): Promise<void> {
  await sql`insert into daten (sammlung, id, daten, geaendert_von) values ('einstellungen', 'allgemein', ${sql.json(teil as never)}, 'N-Flow')
    on conflict (sammlung, id) do update set daten = daten.daten || excluded.daten, version = daten.version + 1,
      geaendert_am = clock_timestamp(), geaendert_von = 'N-Flow'`;
}

/** Beim Start: Ist das eine neue Version? Dann Update festhalten und die Ankündigung zurücknehmen. */
export async function updateErkennen(): Promise<void> {
  try {
    const d = await allgemein();
    const u = (d.update ?? {}) as { version?: string };
    if (u.version === config.version) return;
    const w = (d.wartung ?? {}) as Wartung;
    const heute = tag();
    const faellig = Boolean(w.aktiv && w.datum && w.datum <= heute);
    await setzen({
      update: { version: config.version, vorher: u.version ?? null, zeit: new Date().toISOString(), text: faellig ? String(w.text ?? "") : "" },
      ...(faellig ? { wartung: { aktiv: false, erledigt: heute } } : {}),
    });
    console.log(`Update erkannt: ${u.version ?? "?"} → ${config.version}${faellig ? " (Ankündigung zurückgenommen)" : ""}`);
  } catch (e) {
    console.error("Update-Erkennung:", (e as Error).message);
  }
}

/** Am Wartungstag drei Stunden vorher eine Erinnerung (einmal) */
export function wartungPlanen(): void {
  let erinnert = "";
  setInterval(async () => {
    try {
      const w = ((await allgemein()).wartung ?? {}) as Wartung;
      const heute = tag();
      if (!w.aktiv || w.datum !== heute || !w.zeit || erinnert === heute + w.zeit) return;
      const [h, m] = w.zeit.split(":").map(Number);
      const ab = `${String(Math.max(0, h - 3)).padStart(2, "0")}:${String(m || 0).padStart(2, "0")}`;
      if (uhr() < ab || uhr() >= w.zeit) return;
      const [schon] = await sql`select 1 from betrieb_laeufe where art = 'wartung' and datum = ${heute}`;
      erinnert = heute + w.zeit;
      if (schon) return;
      await sql`insert into betrieb_laeufe (art, datum, stufe, ergebnis) values ('wartung', ${heute}, 'ok', ${sql.json({ text: "Erinnerung verschickt", zeit: w.zeit } as never)}) on conflict do nothing`;
      const alle = await sql<{ id: string }[]>`select id from mitarbeiter where aktiv and not gesperrt`;
      await senden(alle.map((x) => x.id), "system", `Heute ${w.zeit} Uhr: Update von N-Flow`,
        "N-Flow ist dann einige Minuten nicht erreichbar. Bitte offene Berichte vorher senden. Entwürfe bleiben auf dem Handy erhalten.");
    } catch (e) {
      console.error("Wartungserinnerung:", (e as Error).message);
    }
  }, 60_000);
}
