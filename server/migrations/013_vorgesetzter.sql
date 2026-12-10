-- N-Flow · Vorgesetzter je Mitarbeiter
-- Bekommt die Krankmeldung aus der App per Mail. Leer = an die Geschäftsführung.
alter table mitarbeiter add column vorgesetzter uuid references mitarbeiter(id) on delete set null;
