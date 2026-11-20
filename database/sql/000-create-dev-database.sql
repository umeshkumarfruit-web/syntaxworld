-- SyntaxWorld: local development database + role
-- Chalane ka tareeka (aapke apne PowerShell mein, password aap khud type karenge):
--   & "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -h localhost -f C:\CoachingERP\syntaxworld\database\sql\000-create-dev-database.sql
-- Pehle 'postgres' superuser ka password poochega, phir naye app user ka.
-- Dobara chalana safe hai: jo pehle se bana hai use skip karta hai, kuch delete nahi karta.

\set ON_ERROR_STOP on

SELECT NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'syntaxworld_dev') AS need_role \gset
\if :need_role
  \prompt 'syntaxworld_dev ke liye NAYA password banayein (yaad rakhein, kisi ko na batayein): ' app_pw
  -- CREATEDB sirf development ke liye: Prisma migrate ko "shadow database" chahiye hota hai.
  CREATE ROLE syntaxworld_dev LOGIN PASSWORD :'app_pw' NOSUPERUSER NOCREATEROLE CREATEDB;
  \echo 'Role syntaxworld_dev bana.'
\else
  \echo 'Role syntaxworld_dev pehle se hai - skip.'
\endif

SELECT NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'syntaxworld_dev') AS need_db \gset
\if :need_db
  CREATE DATABASE syntaxworld_dev OWNER syntaxworld_dev ENCODING 'UTF8' TEMPLATE template0;
  \echo 'Database syntaxworld_dev bana.'
\else
  \echo 'Database syntaxworld_dev pehle se hai - skip.'
\endif

\connect syntaxworld_dev
ALTER SCHEMA public OWNER TO syntaxworld_dev;
REVOKE ALL ON SCHEMA public FROM PUBLIC;

SELECT current_database() AS database, (SELECT rolname FROM pg_roles WHERE rolname = 'syntaxworld_dev') AS app_role, version();
\echo 'DONE: ab scripts\setup-backend-env.ps1 chalayein.'
