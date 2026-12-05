# Produktivumgebung einrichten

Neben der Testumgebung läuft die Produktivumgebung auf derselben Maschine, aber vollständig
getrennt: eigener Ordner, eigene Datenbank, eigene Adresse, eigene Zugangsdaten.

| | Test | Produktiv |
|---|---|---|
| Ordner | `/docker/n-flow-test` | `/docker/n-flow` |
| Adresse | test.novis-anlagentechnik.de | app.novis-anlagentechnik.de |
| Zweig im Repository | `main` | `produktiv` |
| Datenbank | eigene | eigene, von der Test-Datenbank unabhängig |
| Ablage in SharePoint | Unterordner `Testdaten` | direkt in der Bibliothek |

**Warum zwei Zweige:** die Testumgebung holt mit `sh ops/update.sh` immer den neuesten Stand.
Die Produktivumgebung folgt dem Zweig `produktiv` und ändert sich nur, wenn ein Stand dort
ausdrücklich freigegeben wurde. Sonst liefe jeder Zwischenstand sofort auf den echten Daten.

Alle Befehle im Hostinger-Browser-Terminal als `root`.

## 1. DNS prüfen

`app.novis-anlagentechnik.de` muss auf den **VPS** zeigen, nicht auf das Webhosting der
Firmenwebsite. Im Hostinger-hPanel unter *Domains → DNS-Zonenverwaltung* einen A-Eintrag anlegen
oder korrigieren:

| Typ | Name | Zeigt auf |
|---|---|---|
| A | `app` | `152.239.118.237` |

Danach auf dem Server prüfen — es muss genau diese Adresse erscheinen:

```sh
dig +short app.novis-anlagentechnik.de
```

Steht dort `217.65.157.93`, zeigt der Eintrag auf das Webhosting und die Anmeldung wird
scheitern. Nach einer Änderung kann es bis zu einer Stunde dauern.

## 2. Alten Platzhalter abschalten

Der Platzhalter aus der Anfangszeit beansprucht `app.` noch. Falls der Ordner noch existiert:

```sh
[ -d /docker/nflow ] && cd /docker/nflow && docker compose down || echo "schon weg"
```

## 3. Anmeldung bei Microsoft erlauben

In Entra ID muss die neue Adresse als Rücksprungziel eingetragen sein, sonst verweigert
Microsoft die Anmeldung.

*portal.azure.com → Microsoft Entra ID → App-Registrierungen → N-Flow → Authentifizierung →
Umleitungs-URIs → Hinzufügen:*

```
https://app.novis-anlagentechnik.de/auth/callback
```

Der Eintrag für die Testumgebung bleibt daneben stehen.

## 4. Produktivumgebung anlegen

```sh
git clone -b produktiv github-nflow:Flmtk/N-Flow.git /docker/n-flow
cd /docker/n-flow
```

Die `.env` entsteht aus der Testumgebung — so wandern Tenant, Postfächer und SharePoint-Adresse
ohne Abschreiben mit. Geändert werden nur Umgebung, Adresse und die beiden Geheimnisse:

```sh
cp /docker/n-flow-test/.env .env
chmod 600 .env
sed -i 's/^INSTANZ=.*/INSTANZ=live/' .env
sed -i 's/^DOMAIN=.*/DOMAIN=app.novis-anlagentechnik.de/' .env
sed -i 's#^BASE_URL=.*#BASE_URL=https://app.novis-anlagentechnik.de#' .env
sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 24)/" .env
sed -i "s/^SESSION_SECRET=.*/SESSION_SECRET=$(openssl rand -hex 32)/" .env
grep -q '^ABLAGE_WURZEL=' .env && sed -i 's/^ABLAGE_WURZEL=.*/ABLAGE_WURZEL=/' .env || echo 'ABLAGE_WURZEL=' >> .env
grep -E '^(INSTANZ|DOMAIN|BASE_URL|ABLAGE_WURZEL)=' .env
```

Die letzte Zeile muss `live`, `app.novis-anlagentechnik.de`, die `https://`-Adresse und ein
leeres `ABLAGE_WURZEL=` zeigen.

## 5. Starten

```sh
docker compose up -d --build
docker compose ps
```

Dann <https://app.novis-anlagentechnik.de> öffnen und mit Microsoft anmelden. Die Adressen aus
`ADMIN_EMAILS` werden beim ersten Anmelden automatisch als Geschäftsführung angelegt.

Antwortet die Seite nicht:

```sh
docker compose logs --tail 60 app
docker logs traefik --tail 30 | grep -i "app.novis"
```

## 6. Testumgebung aus der echten Ablage nehmen

Damit Probeläufe nicht mehr in die echten Kundenordner schreiben:

```sh
cd /docker/n-flow-test
grep -q '^ABLAGE_WURZEL=' .env && sed -i 's/^ABLAGE_WURZEL=.*/ABLAGE_WURZEL=Testdaten/' .env || echo 'ABLAGE_WURZEL=Testdaten' >> .env
docker compose exec -T db psql -U nflow -d nflow -c "delete from ablage_ordner;"
docker compose up -d
```

Die zweite Zeile löscht nur die gemerkten Ordner-Verweise, keine Dokumente. Die Testumgebung
legt ihre Ordner danach unter `Testdaten` neu an. Was sie vorher in `Kunden`, `Belege` und
`Intern` abgelegt hat, bleibt liegen und ist in SharePoint von Hand zu löschen.

Das Intranet liest die Testumgebung weiter mit — das ist gewollt, dort wird nur gelesen.

## Alltag

| Was | Wo | Befehl |
|---|---|---|
| Update auf Test einspielen | `/docker/n-flow-test` | `sh ops/update.sh` |
| Freigegebenen Stand auf Produktiv einspielen | `/docker/n-flow` | `sh ops/update.sh` |
| Zurück auf den vorherigen Stand | beide | `sh ops/update.sh zurueck` |
| Sofort sichern | beide | `docker compose exec backup sh /backup.sh jetzt` |
| Protokoll | beide | `docker compose logs --tail 80 app` |

Ein Stand kommt nur auf die Produktivebene, wenn er vorher in den Zweig `produktiv` übernommen
wurde. Das passiert nicht von selbst.

## Noch offen vor echten Kundendaten

- **Sicherung außer Haus.** Die Sicherungen liegen bisher nur auf derselben Maschine. Fällt sie
  aus, sind Daten und Sicherung zusammen weg.
- **Zurückspielen einmal üben**, solange noch nichts dranhängt.
- **SSH-Schlüssel** einrichten und die Passwort-Anmeldung am Server abschalten.
- **E-Mails aus der Testumgebung.** Beide Umgebungen versenden über dieselben echten Postfächer.
  Solange in der Testumgebung erfundene Adressen stehen, geht nichts nach draußen — bei einer
  Kopie echter Kundendaten in die Testumgebung schon.
