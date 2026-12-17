-- Betriebsüberwachung: nächtliche Sicherungskopie, Prüflauf, Wiederherstellungstest, Wochenbericht
create table betrieb_laeufe (
  art       text not null,            -- kopie | pruefung | wiederherstellung | woche
  datum     date not null,            -- Tag (deutsche Zeit), für den der Lauf gilt
  stufe     text not null,            -- ok | warnung | fehler
  ergebnis  jsonb not null default '{}'::jsonb,
  url       text,                     -- PDF bzw. Kopie in SharePoint
  erstellt  timestamptz not null default now(),
  primary key (art, datum)
);

-- Prüfsummen festgeschriebener Rechnungen: einmal erfasst, danach jeden Tag verglichen
create table betrieb_pruefsummen (
  re        text primary key,
  summe     text not null,
  erfasst   timestamptz not null default now()
);
