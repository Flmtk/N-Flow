# Sicherheitsprüfung N-Flow – Dezember 2026

Stand: 17.12.2026, Code-Stand `main` nach Update „Lieferantenangebote“.
Prüfung: Durchsicht des Server-Codes (alle Routen, Rechte, Anmeldung, Sitzungen, Datei-Upload, PDF-Erzeugung, öffentliche Seiten), Abhängigkeiten (`npm audit`) und praktische Angriffe gegen eine lokale Testumgebung.

## Ergebnis in Kürze

Die Grundlage ist solide: Anmeldung über Microsoft Entra mit PKCE und Nonce, Sitzungen als zufällige Token (nur als Hash in der Datenbank), Rechteprüfung auf jeder Route, Datenbank nicht von außen erreichbar, keine Geheimnisse im Repository, durchgängig parametrisierte SQL-Abfragen.

Gefunden wurden **2 kritische, 4 wichtige und 4 kleinere Lücken**. Alle bis auf die unten unter „Offen“ genannten sind behoben und nachgetestet.

## Behoben

| # | Stufe | Befund | Nachweis vorher | Korrektur |
|---|---|---|---|---|
| 1 | kritisch | **Rechteausweitung:** Wer „Mitarbeiter verwalten“ darf, konnte sich selbst zur Geschäftsführung machen (= alle Rechte inkl. Administration), Zugänge der Geschäftsführung ändern, sperren oder einen neuen Geschäftsführer anlegen. | Testkonto Innendienst mit Recht „Mitarbeiter“ → `PATCH /api/mitarbeiter/<eigene ID> {rolle: Geschäftsführung}` → 200, danach `admin: true`. | Rolle „Geschäftsführung“ vergeben, eigene Rolle ändern und Zugänge der Geschäftsführung ändern/sperren/abmelden nur noch mit Recht „Administration“. |
| 2 | kritisch | **Veraltete Bibliotheken mit bekannten Lücken:** fastify 5.6.1 (u. a. Umgehung der Anmeldung über fehlerhafte URLs, Header-Fälschung), @fastify/static 8.3 (Pfad-Umgehung), puppeteer-core 25.12 (Speicher-DoS). 10 Meldungen, davon 1 kritisch, 6 hoch. | `npm audit` | fastify 5.12.10, @fastify/static 11.0.0, @fastify/cookie 11.1.6, puppeteer-core 25.19.0, jose 6.3.1. `npm audit`: 0 Meldungen. |
| 3 | wichtig | **Interne Kalkulation für Monteure lesbar:** Die Einstellung „kalkulation“ (Stundensätze, interne Kosten) kam über die Sammel-Abfrage `/api/daten?s=einstellungen` bei jedem Monteur an, obwohl die Einzelabfrage gesperrt war. | Monteur-Konto: Liste enthielt `kalkulation`. | Sammel- und Änderungsabfrage prüfen das Leserecht je Datensatz. |
| 4 | wichtig | **Monteur konnte Kundendaten ändern**, auch E-Mail und Rechnungsadresse. Rechnungen und Mahnungen wären an eine falsche Adresse gegangen. | `PATCH /api/daten/kunden/K-… {mail: …}` als Monteur → 200. | Bestehende Kunden ändert nur, wer „Plantafel“ darf. Neue Kunden (Kundenaufnahme in der App) gehen weiter. |
| 5 | wichtig | **Eingeschleuster Code (XSS)** an zwei Stellen im Büro: Name des Betreuers auf der Auftragskarte und Kategorie eines Belegs wurden ungeprüft ausgegeben. Ein Monteur hätte über die Belegkategorie Code im Browser der Geschäftsführung ausführen können. | Prüfzeichen in alle Textfelder aller Sammlungen geschrieben, alle Ansichten, Fenster und Druckseiten automatisch durchgeklickt: 2 Treffer. | Beide Stellen mit `esc()`. Wiederholung: 0 Treffer in Büro, App und 14 Druckseiten. |
| 6 | wichtig | **Kein Schutz gegen Datenabfluss bei eingeschleustem Code.** Keine Content-Security-Policy. Der PDF-Browser liest mit vollen Rechten und durfte beliebige Adressen im Internet laden. | Code-Durchsicht | Content-Security-Policy: Verbindungen, Bilder, Schriften nur von N-Flow selbst. PDF-Browser darf nur N-Flow laden, alles andere wird blockiert. Zusätzlich HSTS, Permissions-Policy, Cross-Origin-Opener-Policy. |
| 7 | klein | **Testversand an beliebige Adressen:** Rechnung, Mahnung und Terminbestätigung ließen sich als „Test“ an jede Adresse schicken, also auch Kundendaten nach außen umleiten. | Code-Durchsicht | Testversand nur an Adressen der eigenen Domain. |
| 8 | klein | **PIN der Servicekarte:** Sperre nur je IP-Adresse. Mit gefälschtem `X-Forwarded-For` oder vielen Adressen ließ sich die 6-stellige PIN durchprobieren. | 12 Versuche mit wechselndem Header: keine Sperre. | Server traut nur noch dem direkten Proxy (Traefik). Zusätzlich höchstens 20 Versuche je Aufkleber und Tag. |
| 9 | klein | **Google Fonts:** Jede Seite (auch die öffentliche Servicekarte für Kunden) lud Schriften von Google und übertrug dabei die IP-Adresse. Datenschutzrechtlich angreifbar (LG München I, 2022). | Code-Durchsicht | Schriften liegen jetzt in N-Flow selbst (`web/fonts`, SIL Open Font License). |
| 10 | klein | Zähler der Sperren konnte unbegrenzt wachsen. | Code-Durchsicht | Alte Einträge werden aufgeräumt. |

## Offen (Entscheidung oder größerer Umbau nötig)

| Stufe | Befund | Empfehlung |
|---|---|---|
| wichtig | **Datensicherung nur auf demselben Server**, unverschlüsselt. Bei Verlust oder Übernahme des Servers sind Daten und Sicherungen weg. | Täglich verschlüsselt auf einen zweiten Ort kopieren (z. B. SharePoint oder zweiter Anbieter), der vom Server aus nicht löschbar ist. Wiederherstellung einmal üben. |
| wichtig | **Keine automatischen Tests.** Sicherheitsregeln (wer darf was) können bei künftigen Änderungen unbemerkt wieder aufgehen. | Die Angriffe aus dieser Prüfung als feste Tests ins Repository, Lauf vor jedem Update. |
| mittel | Monteure sehen alle Kunden, Anlagen, Aufträge und Berichte, nicht nur ihre eigenen, sowie Einkaufspreise der Artikel. | Für das kleine Team vertretbar. Ab mehr Mitarbeitern auf eigene Touren und Anlagen im Pool begrenzen, Einkaufspreise nur mit Recht „Preise“. |
| mittel | Anmeldung ordnet über die E-Mail-Adresse zu. | Zusätzlich die feste Microsoft-Kennung (`oid`) speichern und prüfen, Mandant (`tid`) prüfen. |
| klein | Content-Security-Policy braucht `'unsafe-inline'`, weil Büro und App ihre Skripte in der Seite tragen. | Bei der geplanten Aufteilung der Bürodatei die Skripte in eigene Dateien legen, dann `'unsafe-inline'` streichen. |
| klein | Kalender-Abo enthält Zugangshinweise (Schlüssel, Heizraum). Wer den Link hat, sieht sie. | Link im Profil erneuerbar machen, Zugangshinweise aus dem Abo weglassen. |
| klein | „Unterwegs“-SMS ohne Mengenbegrenzung (Kosten). | Höchstens eine SMS je Auftrag und Stunde. |

## Außerhalb des Codes (Server und Microsoft 365)

Siehe Plan Schritt 1 und 2: SSH nur mit Schlüssel und ohne root, Firewall, fail2ban, automatische Updates, Mehrfaktor für alle Konten, Entra-App mit minimalen Rechten und ablaufendem Geheimnis.

## Wie geprüft wurde

- Alle Routen auf Anmeldung und Rechte geprüft (`brauche(...)`), Sonderregeln in `pruefe()` einzeln nachvollzogen.
- Mit drei Testkonten (Geschäftsführung, Innendienst, Monteur) direkt gegen die Schnittstelle angegriffen, nicht über die Oberfläche.
- Code-Einschleusung: Prüfzeichen in alle Textfelder (auch verschachtelte wie Positionen, Messwerte, Mängel, Mitarbeiternamen), danach Büro, App und Druckansichten automatisch durchgeklickt.
- Pfad-Tricks gegen die statischen Dateien (`%2e%2e`, kodierte Schrägstriche): abgewiesen.
- PDFs nach den Änderungen neu erzeugt: Bericht, Rechnung, Kundenstammblatt mit eingebetteter Figtree.
- Nicht geprüft: Verhalten von Traefik und Server-Einstellungen (kein Zugang von hier), Microsoft-365-Einstellungen.
