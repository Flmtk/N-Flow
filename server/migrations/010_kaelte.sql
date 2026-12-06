-- N-Flow · Kälte: Wiegesystem je Monteur freischalten
--
-- Das Wiegesystem (Kältemittel- und Stickstoffflaschen, Wägungen im Einsatz, Wiegelisten)
-- erscheint in der App nur bei Mitarbeitern, für die es in der Administration freigeschaltet ist.
-- Bewusst getrennt von der Qualifikation „Kältemittel (F-Gase)“: die Qualifikation sagt, was jemand
-- kann, die Freischaltung, ob er im Betrieb mit Flaschen arbeitet.
alter table mitarbeiter add column kaelte boolean not null default false;
