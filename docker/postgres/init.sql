-- Creates one login role per service. Safe to run again: existing roles only get their password updated.
-- Each role may create schemas in the database; its migrations create and own the schema of the same name,
-- so no service can read another service's tables.
--
-- psql -v ON_ERROR_STOP=1 -v api_password=… -v payment_password=… -v notification_password=… -v ai_password=… -f init.sql

SELECT format('CREATE ROLE %I LOGIN', name)
FROM (VALUES ('api'), ('payment'), ('notification'), ('ai')) AS roles(name)
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = name)
\gexec

ALTER ROLE api WITH LOGIN PASSWORD :'api_password';
ALTER ROLE payment WITH LOGIN PASSWORD :'payment_password';
ALTER ROLE notification WITH LOGIN PASSWORD :'notification_password';
ALTER ROLE ai WITH LOGIN PASSWORD :'ai_password';

SELECT format('GRANT CONNECT, CREATE ON DATABASE %I TO api, payment, notification, ai', current_database())
\gexec
