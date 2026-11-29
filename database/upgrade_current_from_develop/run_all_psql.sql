-- Run using psql, not pgAdmin Query Tool. Database names can be changed below.
\set ON_ERROR_STOP on
\connect event_db
\ir 01_event_db.sql
\ir verify_event_db.sql
\connect ticket_db
\ir 02_ticket_db.sql
\ir verify_ticket_db.sql
\connect payment_db
\ir 03_payment_db.sql
\ir verify_payment_db.sql
