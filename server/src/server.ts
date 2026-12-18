import Fastify, { type FastifyError } from "fastify";
import cookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { config } from "./config.js";
import { migrieren, sql } from "./db.js";
import { benutzerLaden } from "./sitzung.js";
import { anmeldungRouten } from "./routes/anmeldung.js";
import { systemRouten } from "./routes/system.js";
import { mitarbeiterRouten } from "./routes/mitarbeiter.js";
import { datenRouten } from "./routes/daten.js";
import { dateienRouten } from "./routes/dateien.js";
import { oeffentlicheRouten } from "./routes/oeffentlich.js";
import { kalenderRouten } from "./routes/kalender.js";
import { pushRouten, vorschauPlanen } from "./push.js";
import { mailRouten } from "./mail.js";
import { ablageRouten, ablageStarten } from "./ablage.js";
import { druckBeenden } from "./druck.js";
import { infoBeobachten, infoRouten } from "./info.js";
import { mahnwesenPlanen } from "./mahnwesen.js";
import { fristenPlanen } from "./lieferangebote.js";
import { betriebPlanen, betriebRouten } from "./betrieb.js";
import { updateErkennen, wartungPlanen } from "./wartung.js";
import { einsatzhilfeRouten } from "./einsatzhilfe.js";
import { angebotRouten } from "./angebote.js";
import { einkaufRouten } from "./einkauf.js";
import { fakturierungRouten } from "./fakturierung.js";
import { simulationRouten, simulationStarten } from "./simulation.js";
import { zykBerichtRouten } from "./zykberichte.js";

const app = Fastify({
  logger: { level: config.produktion ? "info" : "debug" },
  // Genau ein Proxy davor (Traefik): nur dem direkten Gegenüber trauen. Weitere X-Forwarded-For-Einträge
  // kommen vom Aufrufer selbst und dürfen z. B. die Sperre bei falscher PIN nicht umgehen.
  trustProxy: (_adresse: string, sprung: number) => sprung === 0,
  bodyLimit: 4 * 1024 * 1024,
});

await app.register(cookie, { secret: config.geheimnis });
app.addHook("onRequest", benutzerLaden);

// Sicherheits-Header. Die Content-Security-Policy erlaubt Verbindungen, Bilder und Schriften nur von
// N-Flow selbst: Selbst wenn jemand Code einschleusen könnte, kann er keine Daten nach außen senden.
// 'unsafe-inline' bleibt nötig, weil Büro und App ihre Skripte in der Seite tragen.
const CSP = [
  "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "font-src 'self'", "connect-src 'self'", "worker-src 'self'", "manifest-src 'self'",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");
app.addHook("onSend", async (_a, antwort) => {
  antwort.header("X-Content-Type-Options", "nosniff");
  antwort.header("Referrer-Policy", "same-origin");
  antwort.header("X-Frame-Options", "DENY");
  antwort.header("Content-Security-Policy", CSP);
  antwort.header("Permissions-Policy", "camera=(self), geolocation=(self), microphone=(), payment=(), usb=()");
  antwort.header("Cross-Origin-Opener-Policy", "same-origin");
  if (config.produktion) antwort.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
});

await app.register(anmeldungRouten);
await app.register(systemRouten);
await app.register(mitarbeiterRouten);
await app.register(datenRouten);
await app.register(dateienRouten);
await app.register(oeffentlicheRouten);
await app.register(kalenderRouten);
await app.register(pushRouten);
await app.register(mailRouten);
await app.register(ablageRouten);
await app.register(infoRouten);
await app.register(einsatzhilfeRouten);
await app.register(angebotRouten);
await app.register(einkaufRouten);
await app.register(fakturierungRouten);
await app.register(simulationRouten);
await app.register(zykBerichtRouten);
await app.register(betriebRouten);

const webOrdner = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web");
await app.register(fastifyStatic, { root: webOrdner, index: ["index.html"] });

// Unbekannte API-Pfade als JSON, alles andere zur Oberfläche
app.setNotFoundHandler((anfrage, antwort) => {
  if (anfrage.url.startsWith("/api/") || anfrage.url.startsWith("/auth/")) {
    return antwort.code(404).send({ fehler: "Nicht gefunden." });
  }
  return antwort.sendFile("index.html");
});

app.setErrorHandler((fehler: FastifyError, anfrage, antwort) => {
  anfrage.log.error(fehler);
  antwort.code(fehler.statusCode && fehler.statusCode < 500 ? fehler.statusCode : 500)
    .send({ fehler: fehler.statusCode && fehler.statusCode < 500 ? fehler.message : "Interner Fehler. Bitte später erneut versuchen." });
});

await migrieren((t) => app.log.info(t));
vorschauPlanen();
ablageStarten();
infoBeobachten();
mahnwesenPlanen();
fristenPlanen();
betriebPlanen();
wartungPlanen();
void updateErkennen();
await simulationStarten();
await app.listen({ host: "0.0.0.0", port: config.port });
app.log.info(`N-Flow ${config.version} (${config.instanz}) läuft auf ${config.baseUrl}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await app.close();
    await druckBeenden();
    await sql.end({ timeout: 5 });
    process.exit(0);
  });
}
