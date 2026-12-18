## Update vom 17.12.2026 (4) — Betrieb: Kopie außer Haus, Prüflauf, Morgenmail

- Anleitung: `docs/betrieb.md`. **Vor dem Update** `SICHERUNG_SCHLUESSEL` und `MS_CLIENT_SECRET_ABLAUF` in die .env eintragen.
- Jede Nacht verschlüsselte Kopie der Sicherung nach SharePoint (`Betrieb/Sicherungen`), sonntags Wiederherstellungstest aus dieser Kopie.
- Jeden Morgen 06:30 Prüflauf mit 15 Prüfungen, PDF nach `Betrieb/Prüfberichte`, kurze Mail an die Geschäftsführung. Sonntags Wochenbericht.
- Administration › Betrieb: Einstellungen, letzter Prüflauf, Verlauf, Läufe von Hand.
- Notfallwerkzeug `ops/sicherung-entschluesseln.mjs` (nur Node.js nötig).
- Testablage: Die Testumgebung legt in SharePoint immer unter „Testdaten“ ab.
- Fehler behoben: Ein abgewiesener direkter Rechnungs-Anlegeversuch zog trotzdem eine Rechnungsnummer (Lücke im Nummernkreis).
- **Änderungshistorie:** Jede Änderung an Kunden, Anlagen, Aufträgen, Berichten, Rechnungen usw. hält die vorherige Fassung fest, direkt in der Datenbank (auch für Änderungen aus der App und aus Hintergrundläufen). Unveränderbar. Im Büro über „Verlauf“ bei Kunde, Anlage und Auftrag: wer hat wann was von was auf was geändert. Zwischenstände einer Bearbeitung durch dieselbe Person innerhalb von 10 Minuten werden zusammengefasst; Rechnungen, Mahnungen, Eingangsrechnungen, Einstellungen, Leihgeräte und Lieferantenangebote immer einzeln.
- **Lückenvermerk:** Lücken im Rechnungsnummernkreis zeigt Administration › Betrieb. Die Geschäftsführung trägt einen Grund ein, der danach nicht mehr änderbar ist. Der Prüflauf zeigt erklärte Lücken als in Ordnung, unerklärte als Fehler.
- **Fremde QR-Aufkleber:** Der Scanner der App nimmt nur Aufkleber von N-Flow an (diese Adresse oder *.novis-anlagentechnik.de). Bei einem fremden Code warnt er, öffnet nichts, schreibt es ins Protokoll und schickt eine Mitteilung ans Büro (neue Mitteilungsart „Fremder QR-Aufkleber“). App-Cache v31.
- Migrationen 015 und 016. Das Server-Image bekommt `pg_restore` dazu.

## Update vom 17.12.2026 (3) — Sicherheit

- Bericht: `docs/sicherheitspruefung-2026-12.md`.
- Mitarbeiter: Geschäftsführung vergeben und ändern nur mit Recht „Administration“.
- Monteure ändern keine bestehenden Kunden mehr (neue Kunden in der App gehen weiter). Interne Kalkulation für Monteure nicht mehr lesbar.
- Zwei Stellen gegen eingeschleusten Code abgesichert, Content-Security-Policy, HSTS, PDF-Browser ohne Internet.
- Testversand nur an Adressen der eigenen Domain. PIN der Servicekarte zusätzlich je Aufkleber begrenzt.
- Schriften liegen in N-Flow selbst, keine Verbindung mehr zu Google.
- Bibliotheken aktualisiert (fastify, @fastify/static, puppeteer-core u. a.), `npm audit` ohne Befund.
- Keine Migration. App-Cache v30. Das Server-Image wird neu gebaut (neue Bibliotheken), das dauert beim Update etwas länger.

## Update vom 17.12.2026 — Lieferantenangebote, Zuweisungs-Mail, Wunschlieferant

- **Einkauf › Angebote:** neben „+ Rechnung erfassen“ gibt es „+ Angebot erfassen“ (Nummer AG-Jahr-laufend). Lieferant, Angebotsnummer, gültig bis, Lieferzeit, Fracht, Vorhaben, PDF und Positionen.
- **Vergleich:** mehrere Angebote ankreuzen › „Vergleichen“. Günstigster Preis je Position und günstigste Summe sind grün. „Annehmen“ kann die anderen gleich ablehnen.
- **Bestellung daraus anlegen** übernimmt die Positionen als Bestellentwurf.
- **Kalkulation:** „+ Angebot (extern) hinzufügen“ öffnet die Auswahl. Angenommene Angebote stehen oben, offene sind blass. Übernommen wird VK = EK + Materialaufschlag; die Position merkt sich Lieferant, AG-Nummer und Gültigkeit.
- **Warnungen (nur intern):** im Kundenangebot, in der Übersicht unter „Braucht Aufmerksamkeit“, als Zähler im Einkauf und als Push an den Ersteller 7 Tage vorher und am Ablauftag. Abschaltbar unter Ich › Einstellungen.
- **Zuweisung:** Wird eine Eingangsrechnung jemandem zum Prüfen zugewiesen, geht die Mail an dessen Postfach statt an info@.
- **App › Bedarf:** Der Monteur kann einen Wunschlieferanten aus der Liste wählen. Das ist ein Vorschlag, das Büro entscheidet.
- Keine Datenbank-Migration. App-Cache v29.

## Update vom 10.12.2026 — Plantafel, Aufgaben, Krankmeldung, Auftragsnummern je Bereich

Einspielen: `cd /docker/n-flow-test && sh ops/update.sh`. **Migration 013** (Spalte `vorgesetzter` bei den Mitarbeitern, läuft beim Start automatisch). App-Cache v26. Enthält auch das Update „Auftrag mit Reitern, Hausverwaltung und Hausmeister“.

**Nach dem Einspielen:**
1. Büro neu laden, N-Flow am Handy einmal ganz schließen und neu öffnen.
2. Einstellungen › Allgemein › **Auftragsnummern**: Kennzahlen prüfen (Gas 17, Wärmepumpe 18, Öl 16, Kälte 19, Sonstige 15, Intern 10).
3. Einstellungen › Allgemein › Firmendaten › **Service-E-Mail**: an diese Adresse geht die Krankmeldung.
4. Administration › Mitarbeiter: bei jedem den **Vorgesetzten** setzen (leer = Geschäftsführung).

**Plantafel**
- Unter dem Namen stehen keine Stunden mehr, dafür ein **i**: Telefon, Qualifikationen, Fahrzeug mit Lagerbestand und Link „Fahrzeug und Lager öffnen“ (neues Fenster, Direktlink `#fz=`).
- Klick auf ein freies Feld: **Neue Aufgabe**, **Auftrag anlegen** (Mitarbeiter und Tag vorbelegt), **Abwesenheit** Krank, Urlaub oder Block. Vom Büro eingetragen gilt sofort, ohne Antrag.
- Krank steht im Plan nur als rotes **„Abwesend“**. Termine an dem Tag bleiben stehen und sind rot markiert („Aufmerksamkeit erforderlich“), dazu ein Eintrag unter „Braucht Aufmerksamkeit“. Abwesend sperrt die Planung wie Urlaub.
- Abwesenheiten und Aufgaben im Plan anklicken zum Bearbeiten oder Löschen.

**Aufgaben (neu)**
- Titel, Kategorie, Von/Bis, Uhrzeit optional, Beschreibung. Mitteilung aufs Handy (neue Mitteilungsart „Aufgaben“).
- In der App unter „Heute“ zum Abhaken, auch offline. Der Monteur darf nur abhaken, ändern kann das Büro.
- Mit Uhrzeit hält die Aufgabe die Zeit bei der Einplanung frei. Aufgaben stehen auch im Kalender-Abo.

**Krankmeldung aus der App**
- Ich › Zeiten › **Krank**: von, bis voraussichtlich, die betroffenen Termine werden angezeigt. Gilt sofort.
- Sofort eine Mail mit **hoher Priorität** an die Service-E-Mail und an den Vorgesetzten, mit den betroffenen Terminen. Kein Grund, keine Diagnose. **Keine Mail an Kunden.** Das Büro bekommt zusätzlich eine Mitteilung („Krankmeldungen“).

**Auftragsnummern je Bereich**
- Kennzahl + fortlaufend, ohne Jahr: Gas 1701, 1702 …, Wärmepumpe 1801 … Nach 99 geht es mit 17100 weiter.
- Der Bereich kommt aus der Energieart der Anlage. Die App hält je Bereich einen kleinen Vorrat für offline. Bisherige Aufträge behalten ihre A-Nummer.

**Weiteres**
- Wochenbericht: Urlaub und Krankheit senken das Soll in der Auslastung.

---




## Update vom 12.12.2026 (2) — Eingangsrechnungen löschen, leere Einträge entfernen

Einspielen: `cd /docker/n-flow && sh ops/update.sh`. Keine Migration.

- Jede Eingangsrechnung, die noch nicht freigegeben ist, hat unten den Knopf **„Rechnung löschen“**. Ein Grund ist Pflicht, zweimal tippen. Freigegebene Rechnungen sind gebucht und werden nicht gelöscht; dort bleibt der Storno der Kontierung.
- In der Liste der Eingangsrechnungen erscheint **„Leere Einträge entfernen (n)“**, solange es Einträge ohne Lieferant, Nummer, Betrag, Original, Kontierung und Zuweisung gibt. Leere Bestellungs-Entwürfe und leere Bedarfsmeldungen werden mit entfernt. Vorher nennt der Knopf die Anzahl und fragt nach.
- Gelöscht wird nur als Vermerk mit Grund, Name und Zeit; der Datensatz bleibt in der Datenbank und lässt sich wiederherstellen. Alles steht im Protokoll.

## Update vom 12.12.2026 — Rechnungen korrigieren, Notbrenner, Fehler „Rechnung erfassen“

Einspielen: `cd /docker/n-flow && sh ops/update.sh`. **Migration 014 läuft beim Start** (trägt fehlende Nummern bei Eingangsrechnungen, Bestellungen und Bedarfsmeldungen nach). App-Cache v28.

**Nach dem Einspielen**
1. Büro mit Strg + F5 neu laden, N-Flow am Handy einmal ganz schließen und neu öffnen.
2. Einstellungen › Preise und Material › „Notbrenner und Leihgeräte“: Bereitstellung und Tagesmiete eintragen. Ohne Preis lässt sich eine Rechnung mit Notbrenner nicht festschreiben. Nachlass bei Wartungsvertrag steht auf 50 %.
3. Fahrzeuge › „+ Notbrenner“: den Weishaupt-Notbrenner anlegen. Er startet im Lager.

**Fehler behoben: „Rechnung erfassen“ tat scheinbar nichts**
- Neue Eingangsrechnungen, Bestellungen und Bedarfsmeldungen verloren beim Anlegen ihre Nummer. Sie waren gespeichert, aber unsichtbar. Jetzt bleibt die Nummer, und Migration 014 holt die unsichtbaren Einträge zurück.

**Rechnungen: Entwurf, Festschreiben, Storno**
- „Rechnungsentwurf anlegen“ am geprüften Bericht ersetzt „Rechnung erzeugen“. Der Entwurf hat noch keine Nummer; Positionen, Mengen, Preise, Texte, Datum sind frei änderbar, Positionen lassen sich hinzufügen (frei oder aus dem Artikelstamm) und löschen. Vorschau mit Wasserzeichen ENTWURF.
- „+ Rechnung ohne Bericht“ in der Rechnungsliste, z. B. für die Notbrenner-Miete.
- „Festschreiben“ (zweimal tippen) vergibt die RE-Nummer, legt das PDF ab und sperrt die Rechnung. Der Server prüft Positionen und Summen noch einmal und lehnt jede spätere Änderung an Positionen und Beträgen ab.
- „Rechnung stornieren“ im Rechnungsfenster, mit Pflicht-Grund: Stornorechnung mit eigener Nummer und Minusbeträgen, Verweis auf das Original. Das Original bleibt unverändert und zeigt „storniert durch …“. Der Bericht steht wieder auf „geprüft“, eine korrigierte Rechnung entsteht über einen neuen Entwurf. Die Mail an den Kunden geht nur auf Knopfdruck und ist als Stornorechnung formuliert.
- Alles im Protokoll.

**Notbrenner und Leihgeräte**
- Gerätekarte unter Fahrzeuge: Hersteller, Typ, Seriennummer, Leistungsbereich, Brennstoff, Baujahr, nächste Prüfung, Notiz.
- Standort: im Lager, im Fahrzeug eines Monteurs, beim Kunden eingebaut, in Wartung. Das Büro bucht mit Datum (auch nachträglich).
- App: Ich › Fahrzeug zeigt alle Notbrenner mit Standort. „Mitnehmen“, „Zurück ins Lager“; in der Anlage des Kunden „Hier einbauen“ bzw. „Ausgebaut, ins Auto / ins Lager“. Funktioniert auch offline.
- Jeder Einbau bis zur nächsten Bewegung ist ein Einsatz; gezählt wird jeder angefangene Kalendertag. Abgeschlossene, nicht abgerechnete Einsätze erscheinen im Rechnungsentwurf der Anlage: „Als Positionen übernehmen“ ergibt Bereitstellung und Miete (ab dem 8. Tag optional ein zweiter Tagessatz, bei Wartungsvertrag mit Nachlass). Wird die Rechnung storniert, ist der Einsatz wieder offen.

## Update vom 10.12.2026 (2) — Geschäftsführung schreibt Berichte

- Wer bei Administration › Mitarbeiter „Im Außendienst einplanbar“ hat, sieht im Büro links **„Meine Einsätze“** (öffnet die App mit den eigenen Aufträgen).
- Am Handy landet diese Person nach der Anmeldung direkt in der App. Von dort geht es mit „Zum Büro“ zurück.
- Im Auftrag gibt es bei geplanten Aufträgen den Knopf **„Bericht ausfüllen“** (bei fremden Aufträgen „Bericht für … ausfüllen“). Er öffnet genau diesen Auftrag in der App, auch wenn er nicht heute liegt.
- Keine Datenbank-Änderung. Nach dem Update im Büro Strg + F5.

## Update vom 06.12.2026 (2) — Simulation und Berichte von Hand

Einspielen: `cd /docker/n-flow-test && sh ops/update.sh`. **Migration 011** (Tabelle `simulation_log`, läuft beim Start automatisch). App-Cache unverändert.

**Angebote:**
- Angebote unter 1.000 € netto gibt der Ersteller selbst frei („Freigeben“ statt „Zur Freigabe an …“). Ab 1.000 € bleibt es beim Vier-Augen-Prinzip. Grenze einstellbar unter Kalkulation › Einstellungen › „Zweite Freigabe ab“ (0 = immer Vier-Augen). Das Protokoll vermerkt die Freigabe ohne zweite Person.
- Alle Zeilen im Angebot lassen sich löschen, auch die festen Nebenkosten (Anfahrt usw., mit * markiert).
- Neues Feld „Gültig bis“ rechts im Angebot: Datum von Hand setzen. Leer bleibt es beim Standard (Tage ab Freigabe aus den Einstellungen). Bei der Freigabe wird das Datum übernommen; liegt es in der Vergangenheit, lehnt N-Flow die Freigabe mit Hinweis ab. Nach der Freigabe ändert man es über „Neue Fassung“.

**Ausprobieren:**
1. Büro › Administration › **Simulation und Prüfung**: Simulation einschalten, Tempo wählen. Unten links erscheint „Simulation läuft“ mit der Uhr der Simulation.
2. Plantafel, Berichte, Rechnungen, Einkauf und die Monteur-App füllen sich wie im echten Betrieb. Unter „Auffälligkeiten“ steht, was N-Flow dabei bemerkt.
3. Zum Schluss „Simulation beenden und Daten entfernen“. Alles Simulierte ist danach weg, echte Daten bleiben unberührt.
4. Einstellungen › Benachrichtigungen › **Tagesbericht / Wochenbericht / Monatsbericht**: Vorschau ansehen, an die Empfänger oder nur an dich senden. Während einer Simulation kannst du auf „Uhr der Simulation“ umschalten.

---

### Simulation Tagesbetrieb (nur Testumgebung)

- Eigene Uhr in Schritten von 10 Minuten, Werktage 7–17 Uhr. Ein Arbeitstag dauert je nach Tempo etwa 30, 10 oder 3 Minuten.
- Was passiert: Störungen (Telefon, QR, Mail) und fällige Wartungen kommen rein, das Büro plant nach Qualifikation und freier Zeit ein, Monteure arbeiten ab und schreiben Berichte, legen Folgeaufträge an und melden Material. Kunden sagen ab, Monteure werden krank und das Büro plant um. Der Einkauf bestellt, Lieferanten bestätigen und liefern, Eingangsrechnungen laufen durch Prüfung, Freigabe und Zahlung. Berichte werden geprüft und abgerechnet, Kunden bezahlen. Abends werden die Arbeitszeiten gebucht.
- „Typische Fehler einstreuen“: ab und zu Fehlplanung, vergessene Arbeitszeit, doppelte Störmeldung, säumiger Kunde, kurzes Zahlungsziel.
- Sicherheit: alle simulierten Datensätze tragen `sim: true`. Keine Mails an Kunden oder Lieferanten, keine SharePoint-Ablage, kein Lagerabgang. Push an die Monteure nur, wenn eingeschaltet. Im Echtbetrieb ist die Simulation gesperrt.
- Die simulierten Tage laufen der echten Uhr voraus. In der App stehen die Einsätze deshalb an den jeweiligen Tagen, nicht unter „Heute“.

### Prüfung auf Auffälligkeiten

Doppelbelegung, Überbuchung, Abwesende verplant, fehlende Qualifikation, liegengebliebene Störung mit hoher Priorität, doppelte Aufträge, Anlage fehlt, nicht abgeschlossene Einsätze, ungeprüfte Berichte, überfällige Rechnungen und Wartungen, unbestätigte Bestellungen, liegende Bedarfsmeldungen, verpasste Zahlungsziele, fehlende Arbeitszeiten. Läuft auch im Echtbetrieb und liefert die Warnungen für die Berichte.

### Berichte von Hand

Tages-, Wochen- und Monatsbericht mit den Inhalten aus den Einstellungen (Einsätze, Umsatz, Offene Posten mit Einkauf, Wartungsquote, Auslastung je Monteur, Warnungen; im Monat zusätzlich das Rohergebnis). Versand per E-Mail von info@ und als Push (neue Mitteilungsart „Berichte“). Ist kein Empfänger angehakt, geht er nur an dich. Der zeitgesteuerte Versand ist noch **nicht** eingeschaltet.

---

## Update vom 06.12.2026 — Wärmepumpe, Kälte und Wiegesystem

Einspielen: `cd /docker/n-flow-test && sh ops/update.sh`. **Migration 010** (Spalte `kaelte` bei Mitarbeiter, läuft beim Start automatisch). App-Cache v23.

**Nach dem Einspielen:**
1. Büro neu laden, N-Flow am Handy einmal ganz schließen und neu öffnen.
2. Administration › Mitarbeiter: bei jedem Monteur, der Kältemittel bewegen darf, **„Wiegesystem freischalten“** anhaken. Das darf nur die Administration, jede Änderung steht im Protokoll. Ohne Haken sieht der Monteur keine Flaschen und keinen Schritt „Kältemittel“, und der Server lehnt Flaschenbuchungen ab.
3. Einstellungen › Allgemein: die **Nummer des Unternehmenszertifikats F-Gase** eintragen (erscheint auf jeder Wiegeliste).
4. Bei Wärmepumpen in den Anlagen **Kältemittel und Füllmenge** nachtragen (Anlage bearbeiten). Ohne Kältemittel rechnet das Messblatt keine Überhitzung und Unterkühlung.
5. Fahrzeuge › „Leere Flaschenanhänger drucken“: Bogen 3 × 8 auf wetterfeste Etiketten drucken, an die Flaschen hängen.

---

### 1. Wärmepumpen-Wartung in der App

- Aufträge auf Wärmepumpen und Kälteanlagen bekommen eigene Schritte: **Anlage** (Hydraulik, Puffer, Hybrid, Warmwasserspeicher ja/nein mit Marke und Inhalt, Software, online ja/nein mit Zugangscode), **Messung** (Quelle, Kältekreis, Heizseite für Luft-, Sole- und Wasser-Wärmepumpen), **Elektrik** (Spannungen, Ströme, Drehfeld, Fehlerspeicher), dann wie gewohnt Befund, Material, Prüfung, Zeiten und Abschluss.
- t₀, t_c, Überhitzung, Unterkühlung, Heißgasüberhitzung, Druckverhältnis, Spreizungen, Heizleistung und Leistungszahl rechnet N-Flow selbst, mit Ampel gegen Richtwerte. Die Sättigungstabellen kommen aus CoolProp (R290, R32, R410A, R134a, R407C, R1234ze, R744, R404A, R507A).
- Die Anlagendaten werden beim Abschluss in die Anlage übernommen und beim nächsten Mal vorbefüllt.
- Der Zugangscode bleibt intern und steht **nicht** im Servicebericht.
- Im Servicebericht zwei neue Seiten „Messblatt Wärmepumpe“ statt des Brenner-Messblatts.

### 2. Abschluss und Tagesabschluss

- Nach „Abschluss“ beim Kunden: Bestätigung mit „Abschluss › Nächster Auftrag“ und Knopf direkt zum nächsten Einsatz. Gilt für alle Auftragsarten.
- Der Tagesabschluss steht unten in der Liste „Heute“, ist immer zugeklappt und zeigt aufgeklappt die Aufträge des Tages.

### 3. Wiegesystem Kältemittel und Stickstoff (nur mit Freischaltung)

- Flaschen bekommen einen NOVIS-Anhänger mit QR-Code. Scannen öffnet die Flasche, ein unbekannter Anhänger startet „Flasche aufnehmen“ (Art, Kältemittel, Lieferant, Pfand, Leergewicht, Bruttogewicht).
- Im Einsatz: Schritt **Kältemittel** mit Absaugen und Befüllen (Flasche scannen, vorher/nachher wiegen) und Stickstoff nach Gewicht, Liter rechnet N-Flow (1,185 kg/m³, 15 °C).
- An der Flasche: Kontrollwägung, Umpumpen von Neuware in Anlagen- oder Recyclingflasche, Lager/Fahrzeug, Rückgabe an den Händler.
- Jede Bewegung ist eine Buchung. Der Server führt Buchungen von mehreren Handys zusammen, löscht nie eine und rechnet den Bestand selbst.
- Zurückgegebene Flaschen bleiben mit ganzem Verlauf gelistet. Bei der Rückgabe legt N-Flow die **Wiegeliste der Flasche** als PDF in SharePoint ab (Kältemittel › Flaschen › Jahr), Aufbewahrung mindestens 5 Jahre.
- Pro Auftrag kommt eine Seite **„Wiegeliste Kältemittel“** in den Servicebericht (Anschrift, Datum, Flaschen, Mengen, CO₂-Äquivalent, Bilanz).
- Büro: Fahrzeuge › Flaschenübersicht mit Verlauf, Bilanz und Abweichungswarnung (> 0,2 kg aus Kontrollwägungen), Wiegeliste als PDF, Anhänger nachdrucken.

### Offen

- Stickstoff-Bezugstemperatur 15 °C mit dem Lieferanten abgleichen.
- Nach diesem Update ausarbeiten: Einkauf und DATEV-Anbindung. E-Rechnung bleibt auf der Liste.

---

## Update vom 05.12.2026 — Kalkulation

Einspielen: `cd /docker/n-flow-test && sh ops/update.sh`. **Keine Migration.** App-Cache v22.

**Nach dem Einspielen:**
1. Büro neu laden, N-Flow am Handy einmal ganz schließen und neu öffnen.
2. Kalkulation › Einstellungen: **die Zeiten im Leistungskatalog füllen.** Alle 26 Positionen stehen pauschal auf 1,0 h — geschätzt habe ich bewusst nichts. Bis dahin stimmt der Angebotspreis, nur die Marge rechnet mit einer Stunde.
3. Dort ebenfalls prüfen: die sieben **Sockelzeiten je Anlagentyp**, die **Prämienwerte** und die **Arbeitszeit je Tag** (unter Interne Kosten, Vorgabe 8 h).
4. Im Richtpreis ein paar Postleitzahlen durchprobieren, ob die Zonen passen. Frankfurt liegt bei 59 km und Offenbach bei 52 — beide knapp über der 50-km-Grenze und damit Zone 3.

---

### 1. Kalkulation für alle Gewerke

- Der Katalog kannte nur Gas: vier Positionen. Jetzt **26 Positionen über fünf Sparten** — Wärmepumpe, Brenner, Heizsystem, Gas, Sonstiges. Oben wählst du die Sparte, darunter filtert sich der Katalog.
- Jede Position trägt zusätzlich eine **Leistungsart** (Inbetriebnahme, Wartung, Störung, Messung, Umbau, Beratung).
- **Zuschläge je Position**: Zugänglichkeit und Altanlage je 25 %, zweiter Monteur und Wochenende je 100 %, Notdienst 50 %. Sie wirken auf die internen Stunden, nicht auf den Angebotspreis — der Kunde sieht seinen Preis, du die ehrliche Marge.
- **Rahmenbedingungen nach Sparte.** Die DVGW-Texte erscheinen nur bei Gas. Neu: F-Gase und Elektroanschluss (Wärmepumpe), 1. BImSchV (Brenner), hydraulischer Abgleich und Trinkwasserhygiene (Heizsystem).
- Die **Zeiten stehen pauschal auf 1,0 h** und sind von dir zu füllen. Erfundene Richtwerte sähen belastbar aus, wären es aber nicht.

### 2. Material aus dem Artikelstamm

- Eine Katalogposition trägt eine **Materialliste**; Nummern und Preise kommen aus dem Artikelstamm, der Verkaufspreis aus EK plus Materialaufschlag.
- Beim Einfügen wandert das Material in den Angebotspreis und der Einkaufspreis in die interne Rechnung. Fehlt ein Artikel im Stamm, sagt N-Flow es sofort statt still mit null zu rechnen.

### 3. Prämie in der Marge

- Die Prämie für vermittelte Wartungsverträge zählt als **einmalige Kosten**: 5 % vom Netto-Jahreswert, höchstens 250 €, ab 24 Monaten Laufzeit. Der Jahreswert folgt dem Wartungszyklus — halbjährlich zählt doppelt.
- Angezeigt werden **beide Margen**: erstes Jahr mit der Prämie, Folgejahr ohne.
- Der Textbaustein zum Wartungsvertrag nennt jetzt **zwei Jahre** statt einem. Vorher hätte die Bedingung „mindestens zwei Jahre" nie zugetroffen und es hätte nie eine Prämie gegeben.

### 4. Richtpreis im Büro

- Unter Kalkulation › Anlagenaufnahme rechnet das Planungsfeld mit: Anlagentyp, Leistung, Geräteanzahl und Postleitzahl ergeben die Pauschale nach K-01, mit Stunden, Zone und Jahreswert. Für das Gespräch, **bevor** jemand hinfährt.
- Die Postleitzahl kommt aus dem gewählten Kunden; N-Flow zeigt den Ort zur Kontrolle. Der Betrag ist der exakte K-01-Wert, daneben steht, was noch dazukommen kann (AwSV, ZÜS, Fremdleistungen) und dass verbindlich nur das Angebot nach der Aufnahme ist.
- Der Weg bleibt wie besprochen: **Aufnahme vor Ort, dann das Angebot.** Die Liste „Bereit für das Angebot" zeigt nur Anlagen, die ein Monteur fertig erfasst hat.

### 5. K-01 je Anlagentyp — bitte ansehen

- N-Flow rechnete für **jede** Anlage mit der Sockelzeit einer Wandtherme (0,80 h). Formularseite 3 kennt sieben Anlagentypen von 0,50 bis 3,00 h. Dadurch war jede Anlage außer einer Wandtherme zu billig: das Blatt „BHZ Freiheitsplatz" (440 kW Öl) ergibt 1.935 €, N-Flow sagte 1.035 €.
- Die sieben Typen stehen jetzt in den Einstellungen und sind anpassbar. Dieselbe Anlage kommt damit auf 1.940 € — 5 € Rundung.
- Die App erfasst die **Bauart** jetzt mit; bisher ging sie beim Speichern verloren. Bei Altanlagen ohne Bauart rät N-Flow aus Energieart und Gerätebezeichnung und schreibt „geraten" dran; in „Bereit für das Angebot" stellst du den Typ je Anlage um.
- Die Proben in den Einstellungen rechnen beide ausgefüllten Blätter nach, damit eine falsche Zeit auffällt.

### 6. Anreisezone an der Postleitzahl — betraf auch Rechnungen

- Die Zone hing am **Ortsnamen**, und die Suche verglich nur das erste Wort. „Bad Nauheim" landete auf Bad Orb: 7 km statt 58, Zone 1 mit 55 € statt Zone 3 mit 130 €. Dasselbe bei „Groß-Gerau" (Großkrotzenburg) und „Bad Soden am Taunus". Das lief in die Anfahrtspauschale auf echten Rechnungen.
- Jetzt entscheidet die **Postleitzahl**. `web/js/plz.js` enthält 1.190 Postleitzahl-Mittelpunkte im Umkreis von 150 km um Biebergemünd; alles darüber ist ohnehin Zone 3. Erzeugt mit `ops/plz-tabelle.js` aus OpenStreetMap-Daten, jederzeit neu erzeugbar.
- Geprüft gegen die 45 bisher handgepflegten Orte: größte Abweichung 4,6 km, und das sind Flächengemeinden. Biebergemünd selbst jetzt 0 km statt 13.
- Der Ortsname bleibt als Rückfall, ergänzt um 36 Orte (westliches Rhein-Main, Taunus, Wetterau, Gießen, Fulda, Maintal). Fehlt beides, rechnet N-Flow mit 30 km und **sagt das**, statt es stillschweigend anzunehmen.
- **Zum Nachrechnen:** Flörsheim (65439) liegt 85 km von Biebergemünd, also Zone 3 mit 130 €. Das K-01-Blatt vom 30.09. hat Zone 2 mit 85 € angesetzt. Mit der richtigen Zone kostet dieselbe Anlage 500 € statt 445 €.

### 7. Fahrzeit und Kilometer anteilig vom Tag

Grundsatz: **eine Fahrt ist eine Fahrt.** Das war an zwei Stellen falsch, und die Fehler hoben sich teilweise gegenseitig auf — darum sah die Marge plausibel aus.

- Im Angebot trug **jede** Anlage die volle Anreisepauschale. Drei Kessel in einem Heizraum in Hanau: 293 € Anreise, gefahren wird einmal für 98 €.
- Intern zählte jede Anlage eine eigene Hin- und Rückfahrt: 222 km und 438 € Fahrtkosten, wo 74 km und 146 € anfallen.
- Jetzt teilen Anlagen an derselben Postleitzahl die An- und Abfahrt, wie es K-01 mit „Anreise aufteilen auf Anlagen" vorsieht. Verschiedene Postleitzahlen bekommen je eine eigene Fahrt.
- **Mehr als ein Tag heißt mehr als eine Anfahrt.** Aus der Grundzeit aller Anlagen und der Fahrzeit rechnet N-Flow die Zahl der Tage. Drei Thermen in Hanau: 6,2 h Arbeit, 1,1 h Fahrt, ein Tag, 85 €. Vier Thermen: 8,3 h, zwei Tage, 170 €. Dieselben drei in Flörsheim: 2,4 h Fahrzeit lassen nur 5,6 h Arbeit am Tag, also auch zwei Tage.
- **Korrektur zu meiner Aussage von heute Mittag:** ich hatte gesagt, in der Marge stecke keine Fahrzeit. Das war falsch — sie steckt drin, nur mit demselben Vervielfachungsfehler.

### 8. Tagesabschluss in der App

- Neu auf „Heute": **Tag abschließen.** Der Monteur trägt die gefahrenen Kilometer und die Fahrzeit des Tages gesamt ein, N-Flow verteilt beides gleichmäßig auf die Einsätze des Tages. Unterwegs reicht ein Richtwert.
- Die Aufteilung geht ohne Rest auf: 100 km auf 3 Einsätze werden 34, 33, 33 — die Summe bleibt 100. Dasselbe bei der Fahrzeit auf zwei Stellen.
- Angefasst werden nur Berichte im Stand „neu". Geprüftes und Abgerechnetes bleibt unberührt.
- Im Büro steht am Bericht, ob der Tag abgeschlossen ist. Wenn nicht, warnt N-Flow, dass die Anfahrt auf der Rechnung sich noch ändern kann.
- **Fahrzeit und Kilometer sind vom Servicebericht verschwunden.** Der Kunde unterschreibt Arbeitszeit und Leistung — beides steht beim Unterschreiben fest. Die Fahrt gehört der Tour und wird abends verteilt; sie auf ein unterschriebenes Blatt zu drucken, hieße den Kunden einen Platzhalter bestätigen zu lassen. Auf der Rechnung steht die Anfahrtspauschale jetzt mit Zone, ohne Kilometerangabe.

### Intranet

- Der Monteur bekommt eine Mitteilung, wenn **neue Unterlagen im Intranet** abgelegt oder ersetzt werden — bisher nur bei Neuigkeiten. Bis drei Änderungen einzeln, darüber als Sammelmeldung.

### Noch offen

- Die Zeiten im Leistungskatalog (26 Positionen, alle auf 1,0 h).
- Der Monteur sieht seine Prämie noch nicht in der App; sie steht im Intranet und in der Kalkulation.
- Artikelstamm per DATANORM: braucht ein Großhändlerkonto mit DATANORM-Zugang.

## Update „Bedarfsmeldung, Kommission und Obergrenzen“ (04.12.2026)

Einspielen: `cd /docker/n-flow-test && sh ops/update.sh`. Keine neuen Einträge in der `.env`. **Migration 009 läuft beim Start automatisch** (neue Spalte bei den Mitarbeitern, Kostenstellen für 2027).

**Nach dem Einspielen:**
- Büro neu laden. Am Handy N-Flow einmal ganz schließen und neu öffnen (App-Cache v19).
- Unter Einkauf › Einstellungen die Vorgaben für die Obergrenzen setzen (Bedarf selbst abholen, Bestellung rausgeben, Rechnung freigeben). 0 heißt: darf das gar nicht.
- Unter Administration › Mitarbeiter bei Frank die eigenen Obergrenzen eintragen, falls er andere haben soll als die Vorgabe. Leer heißt: Vorgabe gilt.
- Unter Einkauf › Einstellungen die Kostenstellen durchsehen. 13 Stück sind für 2027 angelegt; Sachkonten bleiben leer, bis der Steuerberater den Kontenrahmen vorgibt.
- Unter Administration › Rechte steht jetzt auch „Bestellungen und Eingangsrechnungen“ in der Tabelle. Vorher fehlte die Zeile, man konnte das Recht also nur bei der Geschäftsführung nutzen.

**Bedarfsmeldung (BM-JJJJ-NNNN)**
- [x] Der Monteur meldet in der App unter „Heute“, was er braucht: Positionen aus dem Artikelstamm oder von Hand, dazu wofür (Fahrzeug, Auftrag, Anlage oder Kostenstelle), Wunschlieferant, Termin und Bemerkung.
- [x] Das Büro sieht die Meldungen unter Einkauf › Bedarf und macht daraus mit einem Klick einen Bestellentwurf — oder lehnt mit Begründung ab; der Monteur bekommt eine Mitteilung.
- [x] Wird im Fahrzeuglager die Mindestmenge erreicht, legt N-Flow die Bedarfsmeldung selbst an und schickt sie an den Fahrer und den Einkauf. Vorher ging nur eine Mail an einkauf@, der Einkauf musste alles von Hand nachbauen. Pro Fahrzeug bleibt es eine offene Meldung, die nur aktualisiert wird.

**Kommission zum Abholen**
- [x] Jede Bestellung ist entweder „wird geliefert“ oder „Kommission zum Abholen“.
- [x] Bei einer Kommission entsteht der Name beim Bestellen aus Kürzel und Bestellnummer, zum Beispiel „NOVIS FT B-2027-0004“. Genau das sagt der Monteur an der Theke.
- [x] Die Bestellmail bittet dann nicht um Lieferung, sondern um Bereitstellung an der Theke, und nennt Kommissionsname, Abholer und ab wann.
- [x] In der App steht der Kommissionsname groß oben, dazu Händler, Kundennummer und ab wann er bereitliegt. Die Abholung quittiert er wie eine Lieferung, mit Lieferschein-Foto und Fehlmenge.
- [x] Damit ist der Fall abgedeckt, dass Frank beim Großhändler für das Auto oder für keine bestimmte Baustelle etwas holt: Meldung in der App, Kommission vom Büro, Abholung an der Theke, Rechnung läuft über den normalen Weg.

**Rechnung weiterleiten**
- [x] Wer eine Rechnung zugewiesen bekommt, die ihn nichts angeht, drückt in der App „Nicht meine Rechnung“, wählt den Kollegen und schreibt kurz, warum.
- [x] Der Kollege bekommt Mitteilung und Mail samt Begründung, das Büro wird mitinformiert, und der vorige Prüfer erfährt, dass die Rechnung weg ist.
- [x] Prüfvermerke werden dabei zurückgesetzt — bestätigen muss die Person, die es wirklich beurteilen kann.
- [x] Im Büro steht die Weiterleitung mit Begründung über der Rechnung; der Knopf heißt dort jetzt „Anders zuweisen“, sobald schon jemand dran ist.

**Obergrenzen je Mitarbeiter**
- [x] Drei Grenzen je Person: Bedarf selbst abholen, Bestellung rausgeben, Rechnung freigeben.
- [x] Eigener Wert geht vor Vorgabe; leer heißt Vorgabe, 0 heißt: darf das gar nicht. Die Geschäftsführung ist nie begrenzt, damit sich niemand aussperrt.
- [x] Der Server prüft die Grenzen und sagt im Klartext, wer ran muss — nicht nur die Oberfläche.

**Kostenstellen**
- [x] Eigene pflegbare Liste mit Nummer, Bezeichnung, Art (Verwaltung, Vertrieb, Werkstatt, Fahrzeuge, Einmalig) und Sachkonto, statt der freien Textzeilen von vorher.
- [x] Für 2027 angelegt: 1000 Verwaltung und Büro, 1010 Software und IT, 1020 Versicherungen/Kammer/BG, 1030 Rechts- und Beratungskosten, 1100 Werbung und Vertrieb, 1110 Fortbildung, 2000 Werkstatt und Lager, 2010 Werkzeug und Kleingeräte, 2020 Messgeräte und Kalibrierung, 2030 Arbeitskleidung und PSA, 2040 Verbrauchsmaterial ohne Auftrag, 3000 Fahrzeuge allgemein, 9000 Gründung 2027.
- [x] Überall dieselbe Liste: Kontierung, Bestellung, Bedarfsmeldung und Beleg.
- [x] Eine Kostenstelle, auf die schon kontiert wurde, wird nur deaktiviert statt gelöscht.

**Aufgeräumt**
- [x] Belege bekommen ein Feld „Gehört zu“ (Auftragsnummer, Anlage oder Kostenstelle). Die Belegliste für den Steuerberater zeigt es als eigene Spalte. Vorher hatten Rechnungen einen vollen Kontierungsstempel und Belege gar keine Zuordnung.
- [x] Die Rechtetabelle in der Administration kommt jetzt vom Server. Vorher war sie im Büro festverdrahtet, deshalb fehlte „Bestellungen und Eingangsrechnungen“ darin.
- [x] Die Adresse einkauf@ liegt bei den anderen Absendern, damit sich Fahrzeuglager und Einkauf nicht gegenseitig laden.

**Noch offen (braucht Angaben von außen):**
- [ ] Sachkontenliste und Kontenrahmen (SKR03 oder SKR04) vom Steuerberater, dazu die Frage nach einer DATEV-Schnittstelle.
- [ ] Obergrenzen festlegen: wie viel darf Frank selbst beim Großhändler abholen, ab welchem Betrag gibt nur die Geschäftsführung frei.
- [ ] Großhändler mit Kundennummer und Bestellmail als Lieferanten anlegen (Einkauf › Einstellungen).
- [ ] Artikelstamm per DATANORM einlesen (eigenes Update, siehe „N-Flow – Artikelstamm (geplant)“).

## Update „Einkauf: Bestellung, Wareneingang und Eingangsrechnung“ (04.12.2026)

Einspielen: `cd /docker/n-flow-test && sh ops/update.sh`. Keine neuen Einträge in der `.env`, keine Datenbank-Migration (die neuen Sammlungen laufen über `/api/daten`).

**Nach dem Einspielen:**
- Büro neu laden. Am Handy N-Flow einmal ganz schließen und neu öffnen (App-Cache v18).
- Unter Administration › Rechte das neue Recht „Bestellungen und Eingangsrechnungen“ für die Geschäftsführung setzen. Ohne dieses Recht ist der Bereich „Einkauf“ unsichtbar.
- Unter Einkauf › Einstellungen eintragen: Vier-Augen-Grenze (Vorgabe 1.000 € brutto), Kontenrahmen (SKR03 oder SKR04), die Sachkonten vom Steuerberater und die Kostenstellen. Die mitgelieferten Konten sind nur ein Vorschlag.
- Lieferanten anlegen (Name, unsere Kundennummer, Bestellmail, Standard-Sachkonto). Danach füllt N-Flow diese Felder bei jeder Bestellung und Rechnung selbst.
- Das Postfach `einkauf@` muss existieren und für die App freigegeben sein, sonst gehen die Bestellmails nicht raus (steht unten unter „Offen bei Microsoft 365“).

**Bestellung**
- [x] Nummernkreis B-JJJJ-NNNN. Ablauf: Entwurf › Bestellt › Bestätigt › Geliefert (oder Teillieferung).
- [x] Positionen frei oder aus dem Artikelstamm (die Artikelnummer wird übernommen), dazu Lieferant, Wunschtermin, Lieferort, Empfänger und Zuordnung (Auftrag, Anlage, Wartungsvertrag, Fahrzeug, Kostenstelle).
- [x] „Bestellen“ erzeugt das PDF, mailt es an den Lieferanten (Kopie an einkauf@) und legt es in SharePoint ab unter Einkauf › Bestellungen › Jahr › B-Nummer Lieferant. Danach ist die Bestellung gesperrt.
- [x] Bestellbestätigung hinterlegen: Datei, zugesagter Termin, Abweichungen. Der Empfänger bekommt sofort eine Mitteilung, dass eine Lieferung kommt.
- [x] Den Wareneingang quittiert der Monteur in der App: Menge je Position, Lieferschein fotografieren, Fotos bei Schaden, Hinweis fürs Büro. Bei Fehlmenge gehen Mail und Mitteilung ans Büro, der Status wird „Teillieferung“, die offenen Positionen stehen in der Bestellung. Das Büro kann es auch selbst nachtragen.

**Eingangsrechnung**
- [x] Nummernkreis ER-JJJJ-NNNN. Ablauf: Neu › Zugewiesen › In Prüfung › Kontiert und freigegeben › Bezahlt.
- [x] Erfassen mit Lieferant, Rechnungsnummer und -datum, Netto, Umsatzsteuer, Brutto, Fälligkeit, Skontofrist und Skontosatz, Bezug zur Bestellung und dem Original als PDF oder Foto. Brutto und Umsatzsteuer rechnen sich gegenseitig aus.
- [x] Zuweisen an einen Mitarbeiter mit Frist. Er bekommt Mitteilung und Mail und sieht die Rechnung in der App unter „Heute“.
- [x] In der App bestätigt er nur „Passt so, sachlich richtig“ oder stellt eine Rückfrage. Beträge, Konten und Zahlung bleiben beim Büro, und er sieht keine fremden Rechnungen.
- [x] Der Kontierungsstempel ist Pflicht: je Zeile Zuordnung mit Nummer (Auftrag, Anlage, Wartungsvertrag, Fahrzeug, Kostenstelle), Betrag, Umsatzsteuersatz, Sachkonto und ein Haken „weiterberechnen“. Eine Rechnung kann auf mehrere Aufträge verteilt werden; der Rest lässt sich mit einem Klick in die letzte Zeile schreiben.
- [x] „Kontieren und freigeben“ ist gesperrt, solange etwas fehlt: eine Zuordnung, ein Betrag, ein Sachkonto, die Summe stimmt nicht mit dem Rechnungsnetto, oder einer der Vermerke „sachlich richtig“ bzw. „rechnerisch richtig“ fehlt. Was fehlt, steht im Klartext darüber. Der Server prüft dasselbe noch einmal.
- [x] Vier-Augen-Prinzip ab dem eingestellten Betrag: wer erfasst oder zugewiesen hat, gibt nicht selbst frei.
- [x] Ist eine Bestellung verknüpft, muss der Wareneingang quittiert sein, bevor freigegeben werden kann.
- [x] Die Freigabe erzeugt das Deckblatt „Kontierung“ als PDF (Lieferant, Beträge, Kontierungszeilen, alle Vermerke mit Name und Datum) und mailt es mit dem Original an rechnung@. Das Original bleibt unverändert (GoBD); beide liegen in SharePoint unter Steuerberater › Jahr › Monat › Eingangsrechnungen & Belege.
- [x] Danach: bezahlt markieren mit Datum und Skontobetrag (wird aus Satz und Frist vorgeschlagen), oder die Kontierung mit Begründung stornieren. Freigegebene Rechnungen sind gegen Änderungen gesperrt.
- [x] Liste mit Filtern (Zu prüfen, Freigegeben, Erledigt, Alle) und Warnung, wenn in den nächsten fünf Tagen eine Skontofrist abläuft.

**Weiteres**
- [x] Lieferantenstamm unter Einkauf › Einstellungen.
- [x] Zwei neue Mitteilungsarten: „Lieferungen: erwartet und quittiert“ und „Rechnungen, die du prüfen sollst“ (an- und abschaltbar unter Ich › Einstellungen).
- [x] Jeder Schritt steht im Verlauf des Vorgangs und im Protokoll.

**Noch offen (braucht Angaben von außen):**
- [ ] Sachkontenliste und Kontenrahmen (SKR03 oder SKR04) vom Steuerberater, dazu die Frage, ob er die Belege später per DATEV-Schnittstelle will.
- [ ] Vier-Augen-Grenzbetrag festlegen (Vorgabe 1.000 € brutto).
- [ ] Artikelstamm per DATANORM einlesen (eigenes Update, siehe „N-Flow – Artikelstamm (geplant)“).

## Update „Büro im Kartenstil, Navigation wählbar“ (09.11.2026)

Einspielen: `cd /docker/n-flow-test && sh ops/update.sh`. Danach das Büro neu laden; die App am Handy einmal ganz schließen und neu öffnen (App-Cache v17).

**Büro**
- [x] Neue Übersicht mit echten Daten: offene Forderungen nach Alter, Umsatz des Monats, Einzuplanen, Berichte prüfen, fällige Wartungen, Diagramm Umsatz und Zahlungseingang (6 Monate), „Braucht Aufmerksamkeit“, letzte Vorgänge (Rechnungen, Berichte, Angebote), Heute unterwegs, Auslastung der Woche, Fahrzeuge. Ohne Preisrecht werden die Geldkarten ausgeblendet.
- [x] Kartenstil: grauer Grund, weiße Karten mit großem Radius, Figtree, „| service redefined.“ oben rechts.
- [x] Navigation wählbar unter Einstellungen › Allgemein › Navigation: „Seitenleiste links“ oder „Leiste unten“ (gilt für dieses Gerät).
- [x] Links: schmale Leiste mit Zählern am Symbol, beim Überfahren leicht größer mit Schildchen; oben aufklappbar mit Namen, die Markierung gleitet mit.
- [x] Unten: schwebende dunkle Leiste mit Übersicht, Plantafel, Kunden, Berichte, Rechnungen, Kalkulation; „Mehr“ für die übrigen Bereiche, Konto und Speicherstand; Plus für einen neuen Auftrag.
- [x] Bereichswechsel mit gleitender Markierung und kurzer weicher Unschärfe.

**Monteur-App**
- [x] Schwebende dunkle Leiste unten mit gleitender weißer Markierung.
- [x] Heute: drei Tageskacheln (offen, erledigt, Stunden geplant), Karten mit großem Radius.
- [x] Desktop-App: Seitenleiste als runde Karte wie im Büro.

## Update „Monteur-App im Apple-Stil“ (09.11.2026)

Einspielen: `cd /docker/n-flow-test && sh ops/update.sh`. Danach die App am Handy einmal ganz schließen und neu öffnen (App-Cache v16).

- [x] Schlichter Stil: grauer Grund, weiße gruppierte Listen, große Titel, feine graue Symbole, Orange nur für Auftragsart und Akzente. Gilt für Handy und Desktop.
- [x] Oben „| service redefined.“ neben dem Logo (Handy) bzw. unter dem Logo in der Seitenleiste (Desktop).
- [x] Startbild mit NOVIS-Logo, senkrechtem orangem Strich und Slogan. Im dunklen Modus wird das Logo hell dargestellt.
- [x] Heute: Karte mit dem nächsten Termin (feiner oranger Rand, leichtes Leuchten), darunter die Tour als Liste.
- [x] Wischen: nach rechts „Unterwegs“ (ganz durchwischen öffnet direkt das Senden), nach links Anrufen und Karte (ganz durchwischen öffnet die Karte). Lange drücken öffnet die Vorschau. Beim ersten Öffnen zeigt die erste Zeile einmal kurz die Geste.
- [x] Desktop: Unterwegs, Anrufen und Karte erscheinen beim Überfahren am Zeilenende.
- [x] Auftrag öffnen: zuerst die Anlagendaten, dann Hinweise, Vor Ort, Details, Historie, Unterlagen; Anrufen und Karte unten unter „Kontakt“.

## Update „Rabatt und Prüfung vor dem Einreichen“ (09.11.2026)

Einspielen: `cd /docker/n-flow-test && sh ops/update.sh`, danach das Büro neu laden.

- [x] Rabatt im Angebot, in % oder €, für Druckregel-Angebote und Wartungsverträge. Er gilt für die Leistungen, nicht für die geschätzten Nebenkosten. Im PDF erscheinen „Summe Leistungen“ und „abzgl. Rabatt“ nur, wenn ein Rabatt eingetragen ist.
- [x] Beim angenommenen Wartungsvertrag wird die Pauschale an der Anlage mit Rabatt gespeichert.
- [x] Fehler behoben: Ein Angebot ließ sich ohne Auftraggeber einreichen und war danach gesperrt, man musste neu anfangen. Jetzt ist „Zur Freigabe“ gesperrt, bis Auftraggeber, Anschrift, Betreff und Positionen mit Menge und Preis da sind. Was fehlt, steht direkt darüber. Der Server prüft das zusätzlich.

## Update „Anlagenaufnahme und Wartungsvertrag“ (09.11.2026)

Einspielen: `cd /docker/n-flow-test && sh ops/update.sh`. Keine neuen Einträge in der `.env`, keine Datenbank-Migration.

**Nach dem Einspielen:**
- Büro neu laden. Am Handy N-Flow einmal ganz schließen und neu öffnen (App-Cache v15).
- Unter Kalkulation › Einstellungen › Rahmenbedingungen den neuen Baustein „Wartungsvertrag“ prüfen (Leistungsumfang, Laufzeit, Kündigungsfrist). Der Text ist ein Vorschlag und gehört juristisch geprüft.

**Enthalten:**
- [x] Kalkulation › Aufnahmen: Anlagenaufnahme planen, für einen Kunden aus dem Stamm oder einen Interessenten, mit Monteur, Termin und Hinweis. Der Auftrag erscheint in der Plantafel und beim Monteur unter „Heute“.
- [x] Die Aufnahme ist kostenlos; die erste reguläre Anfahrt ist die Inspektion.
- [x] Monteur-App: Einsatz „Anlagenaufnahme“ mit dem Erfassungsformular (Wärmeerzeuger, Brenner, Regelung, Hydraulik, Abgas). Dazu Zustand, Besonderheiten, Fotos, Neutralisation und AwSV.
- [x] Typenschild fotografieren: Hersteller, Typ, Seriennummer, Baujahr und Leistung werden erkannt und orange markiert eingetragen. Das geht auch beim Anlegen einer neuen Anlage.
- [x] Fertige Aufnahmen stehen in der Kalkulation mit der Pauschale nach K-01 (Stunden, Zone) und zählen im Menü mit.
- [x] Ein Klick erstellt das Angebot zum Wartungsvertrag: eine Position je Anlage mit K-01-Preis und Freitext. Der Preis ist anpassbar, die Abweichung von K-01 wird angezeigt. Intern zählt die Fahrt mit.
- [x] Nach dem Angebot geht alles wie gewohnt: Vier-Augen-Freigabe, PDF, SharePoint und Mail an rechnung@.
- [x] Angenommen: Die Anlage bekommt automatisch einen Wartungsvertrag (W-JJJJ-NNN) mit der angebotenen Pauschale. Der Monteur der Aufnahme wird Betreuer, und aus dem Interessenten wird ein Kunde.

## Update „Kalkulation und Angebote“ (09.11.2026)

Einspielen: `cd /docker/n-flow-test && sh ops/update.sh`. Keine neuen Einträge in der `.env`, keine Datenbank-Migration.

**Nach dem Einspielen:**
- Im Büro einmal neu laden. Der Punkt „Kalkulation“ erscheint für die Geschäftsführung (Recht „Kalkulation und Angebote“, unter Administration › Rechte auch für andere Rollen freischaltbar).
- Unter Kalkulation › Einstellungen die internen Werte prüfen (Stundensatz, Zeit je Anlagentyp, Mindestmarge). Vorbelegt sind Werte aus der Excel-Vorlage bzw. Schätzwerte.
- Die Mail nach der Freigabe geht von info@ an rechnung@. Solange Microsoft-Mail noch blockiert ist, steht im Angebot „Mail nicht gesendet“ mit dem Knopf „Mail erneut senden“.

**Enthalten:**
- [x] Kalkulation aus der Excel-Vorlage: Leistungen aus dem Katalog (GDRA-Typen, Stunden), freie Positionen, Nebenkosten (km, Messgerät, Übernachtung) mit Kennzeichnung „geschätzt“.
- [x] Freitextfeld unter jeder Position (auch bei Nebenkosten), erscheint im Angebot unter der Bezeichnung.
- [x] Kunde aus dem Kundenstamm oder Interessent ohne Kundennummer.
- [x] Intern: Kosten, Deckungsbeitrag und Marge live, Warnfarbe unter der Mindestmarge.
- [x] Rahmenbedingungen als Textbausteine zum An- und Abwählen; Texte werden beim Einreichen festgeschrieben.
- [x] Freigabe immer im Vier-Augen-Prinzip: wer erstellt oder eingereicht hat, kann nicht freigeben (Server prüft). Push an die andere Geschäftsführung, Zähler im Menü.
- [x] Nach der Freigabe: PDF (mehrseitig, vorher mit Wasserzeichen ENTWURF), Ablage in SharePoint (Kunden › Kunde › Angebote bzw. Angebote › Interessenten), Mail mit PDF an rechnung@ „bitte versenden“.
- [x] Danach: als versendet markieren, Angenommen/Abgelehnt, neue Fassung (Rev. 2, 3 …) mit erneuter Freigabe. Verlauf und Protokoll.
- [x] Einstellungen: Leistungskatalog, Nebenkosten-Sätze, interne Kosten, MwSt., Gültigkeit, Zahlungsziel, Textbausteine.

## Update „Einsatzhilfen“ (08.11.2026)

Einspielen: `cd /docker/n-flow-test && sh ops/update.sh` (das Update baut das Programm neu, dabei kommt die Texterkennung tesseract dazu und es dauert etwas länger).

**Neu in der `.env` (für SMS, optional):**
- `SMS_API_KEY=` API-Schlüssel von seven.io (Konto auf seven.io anlegen, Guthaben aufladen, unter Entwickler › API-Schlüssel erzeugen)
- `SMS_ABSENDER=NOVIS` (max. 11 Zeichen)
- Ohne Schlüssel geht „Bin unterwegs“ per E-Mail von info@, wenn beim Kunden eine Adresse hinterlegt ist.

**Enthalten:**
- [x] Arbeitsschritte zum Abhaken je Einsatzart und Gerätetyp (Gas-Heizgerät, Gebläsebrenner, Öl, Inbetriebnahme); „entfällt“ möglich; Seite „Arbeitsschritte“ im Servicebericht.
- [x] Büro: Einstellungen › Vorlagen für Arbeitsschritte und Textbausteine.
- [x] Messung: letzte Messwerte klein unter jedem Feld, starke Abweichungen orange, CO und qA über Grenzwert sofort rot bzw. gelb.
- [x] Messausdruck fotografieren: Werte werden erkannt und nach Bestätigung in den Messpunkt übernommen.
- [x] Störungshilfe: Fehlercode eintragen, „Frühere Fälle“ zeigt Ursachen und getauschte Teile bei gleichem Hersteller/Typ.
- [x] „Bin unterwegs“: Kunde per SMS (Absender NOVIS) oder E-Mail informieren, Ankunftszeit wählbar; Vermerk am Auftrag und auf der Tagesliste.
- [x] Kunde: Feld „Mobil (für SMS)“ und Haken „Über die Anfahrt informieren“.
- [x] Fehler behoben: Antippen des abgedunkelten Hintergrunds schließt das Hinweisblatt wieder.

## Update vom 07.11.2026 (großes Update)

Einspielen auf dem Server wie immer: `cd /docker/n-flow-test && sh ops/update.sh`
Die Datenbank-Änderung (Migration 008) läuft beim Start automatisch.

**Neue Einträge in der `.env` (alle optional, sonst gilt der Standard):**
- `MAIL_VON_INFO=info@novis-anlagentechnik.de` (Terminbestätigungen, Nachbestellungen, interne Meldungen)
- `MAIL_VON_RECHNUNG=rechnung@novis-anlagentechnik.de` (Rechnungen, Mahnungen)
- `ANMELDUNG_WOECHENTLICH=1` (montags neu anmelden; `0` schaltet es ab)
- `MAIL_ABSENDER` wird nicht mehr gebraucht.

**Nach dem Einspielen:**
- Alle Anmeldungen enden am nächsten Montag 0:00 Uhr, danach meldet sich jeder einmal neu an (Microsoft fragt nach Kennwort bzw. Bestätigung).
- Am Handy N-Flow einmal ganz schließen und neu öffnen, damit die neue Version geladen wird (App-Cache v9).
- Die Postfächer `info@` und `rechnung@` müssen in Microsoft 365 existieren und für die App freigegeben sein (siehe `docs/entra-app.md`, Abschnitt 4).

**Enthalten:**
- [x] Messung: leere Messpunkte erlaubt, dann Begründung im Bemerkungsfeld.
- [x] E-Mails als richtige HTML-Mails mit Logo, Info-Kasten und Impressum; Terminbestätigungen von info@, Rechnungen und Mahnungen von rechnung@.
- [x] Startbild beim ersten Öffnen am Tag (App und Büro): Logo baut sich auf und fliegt an seinen Platz. Nicht beim QR-Sprung, Antippen überspringt.
- [x] Ladebildschirm mit „service redefined.“ bei jedem weiteren Öffnen der App aus geschlossenem Zustand; die App startet immer auf „Heute“ (außer beim QR-Sprung).
- [x] Montags neu anmelden (Büro und App), Hinweis auf der Anmeldeseite, nicht gesendete Einträge bleiben erhalten.
- [x] App fühlt sich wie eine echte App an: kein Tap-Blitz, keine Verzögerung, kein Zoom bei Eingaben, kein Ziehen-zum-Aktualisieren, Statusleiste in Kopffarbe, Hover nur mit Maus.
- [x] Bewegungen mit Federn: Rückmeldung beim Drücken, Hinweisblatt ziehen/schnippen, Mitteilung wegwischen, Aufträge nach links wischen („Anrufen“), Vor/Zurück-Übergang, durchscheinende Leiste unten.
- [x] App am PC: Anlage gleitet rechts herein, die Tagesliste bleibt stehen; am Kopf wegziehen, ✕ oder Esc.
- [x] Büro: Schubladen kommen von rechts und gehen dorthin zurück, am Kopf wegziehen; „i“ in der Plantafel auf dem iPad immer sichtbar.
- [x] „Bewegung reduzieren“ und „Transparenz reduzieren“ am Gerät werden berücksichtigt.

## Erledigt im Update vom 24.10.2026

- [x] Neues Design: weißer bis leicht grauer Arbeitsbereich, Seitenleiste leicht grau, Überschriften in Serifenschrift, Logo im Kasten oben links mit dem N aus dem NOVIS-Logo, neue App-Symbole.
- [x] Farbschema Orange, Grau oder Weiß (Büro: Einstellungen › Allgemein; App: Ich › Einstellungen), Hell/Dunkel.
- [x] App: „Intranet“ heißt „Info“, Neuigkeiten und Dokumente aus SharePoint, Suche.
- [x] App: „Ich“ mit Reitern Zeiten (Stempeln, Urlaub und Block, Kalender), Belege, Fahrzeug, Einstellungen (Farbschema, Darstellung, Sprache, Kalender, Mitteilungen, Version).
- [x] Interne Hinweise mit „i“: Plantafel und Auftrag im Büro, Anlagenakte, Monteur-App; bleiben in der Akte, erledigt markierbar.
- [x] Unterlagen zur Anlage (Upload in Büro und App, Ablage in SharePoint), passende Herstellerunterlagen automatisch, Vorladen der Tagestour, offline lesbar.
- [x] Fahrzeuge: Zuordnung, Verbrauch aus Tankbelegen, Reifen und Einlagerung, TÜV/Inspektion/UVV/Leasing mit Hinweisen.
- [x] Fahrzeuglager: Soll und Mindestmenge, Abbuchung aus den Berichten, Mail an einkauf@ zum Nachbestellen.
- [x] Mahnwesen: Stufen, Fristen und Gebühren einstellbar, PDF, Versand, Ablage in SharePoint, morgendliche Meldung an rechnung@.
- [x] Zahlungsverhalten je Kunde (pünktlich, oft verspätet, Zahlungsprobleme) in Kunde, Anlage, Auftrag und Rechnungsliste.
- [x] Belegliste je Monat (PDF und CSV) in SharePoint, Fotoseiten im Bericht auf mehrere Seiten verteilt.

## Offen bei Microsoft 365 (macht Florian, keine Programmierung)
- [ ] Mailsperre 5.7.708: Abo prüfen (Testversion → bezahlt) bzw. Supportfall öffnen; DKIM für novis-anlagentechnik.de aktivieren; SPF prüfen.
- [ ] Freigegebene Postfächer `info@`, `einkauf@` und `rechnung@` anlegen und für die App freigeben.
- [ ] SharePoint: freischalten, danach `Sites.FullControl.All` entfernen, „Alles nachholen“. Website-Anzeigename „NOVIS Test“.
- [ ] Ordner `Intranet` mit Unterordnern anlegen, erste Neuigkeit veröffentlichen.
- [ ] Testkonto `test.monteur@novis-anlagentechnik.de` ohne Lizenz anlegen, der App N-Flow zuweisen, in N-Flow als Monteur anlegen.

## Vor dem Echtbetrieb
- [ ] Server: Anmeldung per SSH-Schlüssel, Passwort-Anmeldung abschalten.
- [ ] Zweite Sicherungskopie außerhalb des Servers.
- [ ] Live-Umgebung `app.novis-anlagentechnik.de` mit eigener SharePoint-Website „NOVIS“ (Weiterleitungs-URI in Entra, `INSTANZ=live`).
- [ ] Mail.Send per Exchange-Zugriffsrichtlinie auf das Service-Postfach beschränken.

## Später
- [ ] XRechnung / E-Rechnung.
- [ ] Routenplanung mit echtem Kartendienst.
- [ ] Weitere Erinnerungen (Stempeln, 30 Min. vor Termin, Bericht eingegangen).
- [ ] Weitere Sprachen in der App.
