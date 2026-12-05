## Update „Fahrzeit und Kilometer anteilig vom Tag" (05.12.2026)

Einspielen: `cd /docker/n-flow-test && sh ops/update.sh`. Keine Migration. App-Cache v22.

Grundsatz: **eine Fahrt ist eine Fahrt.** Die Anreise gehört der Tour, nicht dem einzelnen Einsatz. Das war an zwei Stellen falsch gerechnet.

**Angebot: Anreise je Objekt, nicht je Anlage**
- [x] Ein Angebot aus der Aufnahme machte je Anlage eine Position, und jede trug die **volle** Anreisepauschale. Drei Kessel in einem Heizraum in Hanau: 293 € Anreise im Angebot, gefahren wird einmal für 98 €.
- [x] Jetzt teilen Anlagen unter derselben Postleitzahl die An- und Abfahrt, so wie es Formular K-01 mit „Anreise aufteilen auf Anlagen" vorsieht. Zwei Objekte eines Kunden an verschiedenen Postleitzahlen bekommen weiter je eine eigene Fahrt.
- [x] **Mehr als ein Tag heißt mehr als eine Anfahrt.** Aus der Grundzeit aller Anlagen und der Fahrzeit rechnet N-Flow, wie viele Tage das Objekt braucht, und teilt entsprechend. Drei Thermen in Hanau: 6,2 h Arbeit, 1,1 h Fahrt, ein Tag, eine Anfahrt für 85 €. Vier Thermen: 8,3 h, zwei Tage, zwei Anfahrten. Dieselben drei Thermen in Flörsheim: 2,4 h Fahrzeit lassen nur 5,6 h Arbeit am Tag, also auch zwei Tage. Die Arbeitszeit je Tag steht unter Kalkulation › Einstellungen › Interne Kosten.
- [x] Im Positionstext steht, dass die Anfahrt geteilt ist — der Kunde sieht, warum die zweite Anlage günstiger ist.
- [x] Im Richtpreis gibt es dafür das Feld „Anlagen mit einer Anfahrt".

**Dieselbe Rechnung intern**
- [x] Die interne Rechnung zählte je Anlage eine eigene Hin- und Rückfahrt: drei Anlagen in einem Heizraum ergaben 222 km und 438 € Fahrtkosten, wo 74 km und 146 € anfallen. Jetzt wird durch die Zahl der Anlagen geteilt, die mit einer Fahrt bedient werden.
- [x] **Korrektur zu meiner früheren Aussage:** ich hatte gesagt, in der Marge stecke keine Fahrzeit. Das war falsch — sie steckt drin (Fahrzeit über den Tempo-Wert und Fahrzeugkosten je km), nur mit demselben Vervielfachungsfehler.

**Tagesabschluss in der App**
- [x] Neu auf „Heute": **Tag abschließen.** Der Monteur trägt die gefahrenen Kilometer und die Fahrzeit des Tages gesamt ein, N-Flow verteilt beides gleichmäßig auf die Einsätze des Tages und schreibt den Anteil in jeden Bericht. Unterwegs reicht ein Platzhalter.
- [x] Die Aufteilung geht ohne Rest auf: 100 km auf 3 Einsätze werden 34, 33, 33 — die Summe bleibt 100. Dasselbe bei der Fahrzeit auf zwei Stellen.
- [x] Angefasst werden nur Berichte im Stand „neu". Was das Büro geprüft oder abgerechnet hat, bleibt unberührt.
- [x] Im Büro steht am Bericht, ob der Tag abgeschlossen ist. Ist er es nicht, warnt N-Flow: die Anfahrt auf der Rechnung kann sich noch ändern.

**Noch zu klären:** Der Servicebericht führt Fahrzeit und Kilometer in den Summen. Verteilt der Monteur sie erst abends, stehen beim Unterschreiben Platzhalter drin. Entweder der Bericht geht erst nach dem Tagesabschluss raus, oder Fahrzeit und Kilometer verschwinden vom unterschriebenen Blatt und bleiben eine Sache der Abrechnung. Sag, was dir lieber ist.

## Update „Richtpreis im Büro, K-01 je Anlagentyp" (05.12.2026)

Einspielen: `cd /docker/n-flow-test && sh ops/update.sh`. Keine Migration. App-Cache v21.

**Richtpreis überschlagen**
- [x] Unter Kalkulation › Anlagenaufnahme rechnet das Planungsfeld jetzt mit: Anlagentyp, Leistung, Geräteanzahl und Ort ergeben die Pauschale nach K-01, mit Stunden, Zone und Jahreswert. Für das Gespräch mit dem Kunden, bevor jemand hinfährt.
- [x] Die Postleitzahl kommt aus dem gewählten Kunden und ist überschreibbar; N-Flow zeigt den dazugehörigen Ort zur Kontrolle. Unbekannte Postleitzahl: Hinweis statt stiller Annahme.
- [x] Der Weg selbst bleibt wie besprochen: Aufnahme vor Ort, dann das Angebot. Der Richtpreis ist ausdrücklich unverbindlich.

**K-01 nach Anlagentyp — wichtig**
- [x] N-Flow rechnete für **jede** Anlage mit der Sockelzeit einer Wandtherme (0,80 h). Deine Formularseite 3 hat sieben Anlagentypen mit Sockelzeiten von 0,50 bis 3,00 h. Dadurch war jede Anlage außer einer Wandtherme zu billig: das Blatt „BHZ Freiheitsplatz" (440 kW Öl) ergibt 1.935 €, N-Flow sagte 1.035 €.
- [x] Die sieben Typen stehen jetzt in den Einstellungen unter Preise und sind einzeln anpassbar. Mit ihnen kommt dieselbe Anlage auf 1.940 € — 5 € Rundungsunterschied zum Blatt.
- [x] Die App erfasst die **Bauart** jetzt mit; bisher ging sie beim Speichern verloren. Bei Anlagen ohne Bauart rät N-Flow aus Energieart und Gerätebezeichnung und zeigt „geraten" an — in der Liste „Bereit für das Angebot" lässt sich der Typ je Anlage umstellen.
- [x] Die Proben in den Einstellungen rechnen beide Blätter nach, damit eine falsche Zeit sofort auffällt.

**Anreisezone an der Postleitzahl — betrifft auch Rechnungen**
- [x] Die Zone hing am **Ortsnamen**, und die Suche verglich nur das erste Wort. „Bad Nauheim" landete auf Bad Orb: 7 km statt 58, Anreise Zone 1 mit 55 € statt Zone 3 mit 130 €. Dasselbe bei „Groß-Gerau" (Großkrotzenburg) und „Bad Soden am Taunus". Das lief in die Anfahrtspauschale auf echten Rechnungen.
- [x] Jetzt entscheidet die **Postleitzahl**. `web/js/plz.js` enthält 1.190 Postleitzahl-Mittelpunkte im Umkreis von 150 km um Biebergemünd; alles darüber ist nach deiner Zonentabelle ohnehin Zone 3. Erzeugt mit `ops/plz-tabelle.js` aus OpenStreetMap-Daten (über suche-postleitzahl.org), neu erzeugbar.
- [x] Geprüft gegen die 45 bisher handgepflegten Orte: größte Abweichung 4,6 km, und das sind Flächengemeinden, wo Ortsmitte und Postleitzahl-Schwerpunkt auseinanderliegen. Biebergemünd selbst jetzt 0 km statt 13.
- [x] Der Ortsname bleibt als Rückfall für Datensätze ohne Postleitzahl, und ist dafür um 36 Orte ergänzt (westliches Rhein-Main, Taunus, Wetterau, Gießen, Fulda, Maintal). Fehlt beides, rechnet N-Flow mit 30 km und **sagt das auch**, statt es stillschweigend anzunehmen.
- [x] Die Ortssuche selbst nimmt nur noch ganze Namen oder eindeutige Anfänge („Frankfurt" → „Frankfurt am Main"). Mehrdeutiges gilt als nicht gefunden — lieber kein Treffer als ein falscher.

**Alte Fassung dieses Abschnitts (ersetzt)**
- [x] Die Ortssuche verglich nur das **erste Wort**. „Bad Nauheim" landete auf Bad Orb: 7 km statt 58, Anreise Zone 1 mit 55 € statt Zone 3 mit 130 €. Dasselbe bei „Groß-Gerau" (Großkrotzenburg) und „Bad Soden am Taunus". Das lief in die Anfahrtspauschale auf echten Rechnungen.
- [x] Jetzt zählt nur noch der ganze Name oder ein eindeutiger Anfang („Frankfurt" → „Frankfurt am Main"). Mehrdeutiges gilt als nicht gefunden — lieber kein Treffer als ein falscher.
- [x] 36 Orte ergänzt: westliches Rhein-Main (Wiesbaden, Mainz, Flörsheim, Rüsselsheim, Hofheim, Groß-Gerau), Taunus, Wetterau, dazu Gießen, Fulda und das Maintal bis Gemünden. Eine Postleitzahl vor dem Ort wird abgeschnitten.

**Zum Nachrechnen:** Flörsheim (65439) liegt 85 km von Biebergemünd, also Zone 3 mit 130 €. Das K-01-Blatt vom 30.09. hat dort Zone 2 mit 85 € angesetzt. Mit der richtigen Zone kostet dieselbe Anlage 500 € statt 445 €.

# N-Flow · Liste der Updates

## Update „Kalkulation für alle Gewerke, Prämie in der Marge" (05.12.2026)

Einspielen: `cd /docker/n-flow-test && sh ops/update.sh`. Keine neuen Einträge in der `.env`, keine Migration.

**Nach dem Einspielen:**
- Büro neu laden. Am Handy N-Flow einmal ganz schließen und neu öffnen (App-Cache v20).
- Unter Kalkulation › Einstellungen die Zeiten im Katalog füllen. Sie stehen **pauschal auf 1,0 h** — geschätzt habe ich bewusst nichts, das werden deine Erfahrungswerte. Bis dahin stimmt der Angebotspreis, nur die Marge rechnet mit 1,0 h.
- Dort ebenfalls die Prämienwerte prüfen: Satz, Höchstbetrag, Mindestlaufzeit, Laufzeit neuer Verträge.

**Kalkulation**
- [x] Der Katalog hatte vier Positionen, alle aus dem Gasnetz. Jetzt **26 Positionen über fünf Sparten**: Wärmepumpe, Brenner, Heizsystem, Gas und Sonstiges.
- [x] Die Zeiten je Position stehen **pauschal auf 1,0 h** und sind von dir zu füllen — erfundene Richtwerte sähen belastbar aus, wären es aber nicht.
- [x] Jede Position trägt eine **Sparte** und eine **Leistungsart** (Inbetriebnahme, Wartung, Störung, Messung, Umbau, Beratung). Über dem Katalog wählst du die Sparte, die Knöpfe filtern sich — dasselbe in den Einstellungen.
- [x] **Zuschläge je Position**: Zugänglichkeit und Altanlage je 25 %, zweiter Monteur und Wochenende je 100 %, Notdienst 50 %. Sie wirken auf die internen Stunden, nicht auf den Angebotspreis — der Kunde sieht sie nicht, deine Marge schon.
- [x] **Rahmenbedingungen nach Sparte.** Die DVGW-Texte erscheinen nur noch bei Gas. Neu dazu: F-Gase und Dichtheitsprüfung sowie Elektroanschluss und Aufstellort bei der Wärmepumpe, Abgasmessung nach 1. BImSchV beim Brenner, hydraulischer Abgleich und Trinkwasserhygiene beim Heizsystem. Vorgeschlagen wird, was zu den Positionen im Angebot passt; „Alle anzeigen" holt den Rest.

**Material aus dem Artikelstamm**
- [x] Eine Katalogposition kann eine **Materialliste** tragen. Nummern und Preise kommen aus dem Artikelstamm unter Einstellungen › Preise und Material; der Verkaufspreis entsteht aus dem EK plus Materialaufschlag.
- [x] Beim Einfügen wandert das Material in den Angebotspreis und der Einkaufspreis in die interne Rechnung. Fehlt ein Artikel im Stamm, sagt N-Flow es sofort.

**Prämie in der Marge**
- [x] Die Prämie für vermittelte Wartungsverträge zählt jetzt als **einmalige Kosten** in der internen Rechnung: 5 % vom Netto-Jahreswert je Vertrag, höchstens 250 €, erst ab 24 Monaten Laufzeit.
- [x] Der Jahreswert folgt dem **Wartungszyklus der Anlage** — bei halbjährlicher Wartung zählt die Pauschale doppelt.
- [x] Angezeigt werden **beide Margen**: die mit der einmaligen Prämie und die des Folgejahres ohne sie. So siehst du, was im ersten Jahr hängen bleibt und was danach.
- [x] Der Textbaustein zum Wartungsvertrag nennt jetzt **zwei Jahre Laufzeit** statt einem. Vorher hätte die Bedingung „mindestens zwei Jahre" nie zugetroffen und es hätte nie eine Prämie gegeben.

**Intranet**
- [x] Der Monteur bekommt jetzt auch eine Mitteilung, wenn **neue Unterlagen im Intranet abgelegt** oder vorhandene ersetzt werden — bisher nur bei Neuigkeiten. Bis zu drei Änderungen kommen einzeln, darüber als eine Sammelmeldung.

**Noch offen:**
- [ ] Die Zeiten im Leistungskatalog: 26 Positionen, alle auf 1,0 h.
- [ ] Der Monteur sieht seine Prämie noch nicht in der App — bisher steht sie nur im Intranet und in der Kalkulation.
- [ ] Artikelstamm per DATANORM: braucht ein Großhändlerkonto mit DATANORM-Zugang.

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
