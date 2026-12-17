# Betrieb: Kopie außer Haus, Prüflauf, Morgenmail

N-Flow überwacht sich selbst. Alles läuft automatisch, nichts geht an Kunden.

| Wann (deutsche Zeit) | Was |
|---|---|
| täglich 02:00 | Sicherung der Datenbank auf dem Server (Container `backup`, wie bisher) |
| täglich 03:00 | **Kopie außer Haus:** neueste Sicherung mit AES-256 verschlüsseln und nach SharePoint legen |
| sonntags 04:00 | **Wiederherstellungstest:** die Kopie aus SharePoint holen, entschlüsseln, in eine leere Prüfdatenbank einspielen, Datensätze zählen, Prüfdatenbank wieder löschen |
| täglich 06:30 | **Prüflauf:** 15 Prüfungen, PDF nach SharePoint, kurze Mail an die Geschäftsführung |
| sonntags nach dem Prüflauf | **Wochenbericht** als PDF, Link in der Sonntagsmail |

Läuft der Server zur Uhrzeit nicht, wird der Lauf nachgeholt, sobald er wieder läuft. Jeder Lauf passiert höchstens einmal am Tag.
Von Hand: Administration › Betrieb.

## Ablage in SharePoint

```
Betrieb/
  Sicherungen/Täglich/       nflow_2027-03-04_0200.nflow-sicherung   (14 behalten)
  Sicherungen/Wöchentlich/   sonntags                                (8 behalten)
  Sicherungen/Monatlich/     am 1. des Monats                        (12 behalten)
  Prüfberichte/2027/2027-03/ 2027-03-04 Prüfbericht.pdf
  Wochenberichte/2027/       2027 KW 10 Wochenbericht.pdf
```

Ältere Kopien löscht N-Flow. Sie liegen danach noch 93 Tage im Papierkorb der SharePoint-Website.
Die Testumgebung legt alles unter `Testdaten/Betrieb/` ab und schreibt `[test]` in den Betreff.

## Die 15 Prüfungen

- **Datensicherung:** Sicherung der Nacht vorhanden und nicht auffällig klein, Kopie außer Haus gelungen, letzter Wiederherstellungstest höchstens 8 Tage alt und bestanden.
- **Daten:** Rechnungsnummern lückenlos, festgeschriebene Rechnungen unverändert (Prüfsumme je Rechnung), Nummernkreise passen zu den vergebenen Nummern, keine Aufträge ohne Anlage.
- **Technik:** Speicherplatz, Datenbank, HTTPS-Zertifikat, SharePoint-Ablage ohne Fehler, Ablaufdatum des Microsoft-Geheimnisses.
- **Sicherheit:** abgelehnte Anmeldungen, Änderungen an Zugängen und Rechten der letzten 24 Stunden, falsche PIN und Sperren an der Servicekarte.

## Änderungshistorie und Lückenvermerke

- Die Datenbank hält bei jeder Änderung an einem Datensatz die vorherige Fassung in `daten_historie` fest. Die Tabelle lässt sich nicht ändern oder löschen, die Datenbank weist das selbst ab.
- Lücken im Rechnungsnummernkreis lassen sich nicht löschen, nur mit einem Vermerk erklären (`nummern_vermerke`, ebenfalls unveränderbar). Eintragen: Administration › Betrieb.

## Einrichtung (einmalig, je Server)

1. **Schlüssel erzeugen** (am Mac im Terminal oder auf dem Server):
   ```
   openssl rand -base64 32
   ```
2. Den Schlüssel **an zwei Orten außerhalb des Servers** aufbewahren: im Passwortmanager und ausgedruckt im Tresor. Ohne ihn lässt sich keine Kopie mehr öffnen, auch von uns nicht.
3. In `/docker/n-flow/.env` eintragen:
   ```
   SICHERUNG_SCHLUESSEL=<der Schlüssel>
   MS_CLIENT_SECRET_ABLAUF=<Ablaufdatum aus Entra, JJJJ-MM-TT>
   ```
   Optional: `BETRIEB_MAIL=` (Empfänger, sonst die Geschäftsführung), `BETRIEB_KOPIE_UHRZEIT`, `BETRIEB_TEST_UHRZEIT`, `BETRIEB_BERICHT_UHRZEIT`.
   Auf dem Test-Server derselbe Schlüssel oder ein eigener; wer dort keine Morgenmail will: `BETRIEB_AUS=1`.
4. Update einspielen (`sh ops/update.sh`). Danach Administration › Betrieb › „Kopie jetzt“, „Wiederherstellung testen“, „Jetzt prüfen“.

Die Kennung im Bericht (z. B. `e8f1351d`) zeigt, welcher Schlüssel verwendet wurde. Sie verrät den Schlüssel nicht.

## Notfall: Server weg, Daten aus SharePoint zurückholen

1. In SharePoint unter `Betrieb/Sicherungen/Täglich/` die neueste Datei herunterladen.
2. Entschlüsseln, nur Node.js nötig (auch auf dem Mac):
   ```
   node ops/sicherung-entschluesseln.mjs nflow_2027-03-04_0200.nflow-sicherung nflow.dump
   ```
   Das Programm fragt nach dem Schlüssel.
3. Neuen Server wie in `docs/einrichtung-server.md` aufsetzen, dann:
   ```
   docker compose cp nflow.dump db:/tmp/nflow.dump
   docker compose exec db pg_restore --clean --if-exists --no-owner -U nflow -d nflow /tmp/nflow.dump
   docker compose restart app
   ```

## Später: eigener Server und Redundanz in Frankfurt

Das Ziel der Kopie ist austauschbar. Ohne SharePoint schreibt N-Flow in einen Ordner (`SICHERUNG_KOPIE_ORDNER`), z. B. ein NAS oder ein eingebundenes Laufwerk des Servers in Frankfurt. Der Wiederherstellungstest prüft dann diese Kopie.
