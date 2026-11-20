-- Syntax World ERP: local development + test databases and app role
-- Chalane ka tareeka (aapke apne PowerShell mein, password aap khud type karenge):
--   & "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -h localhost -f C:\CoachingERP\syntaxworld\database\sql\000-create-dev-database.sql
-- Pehle 'postgres' superuser ka password poochega, phir naye app user ka.
-- Dobara chalana safe hai: jo pehle se bana hai use skip karta hai, kuch delete nahi karta.

\set ON_ERROR_STOP on

SELECT NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'syntax_world_app') AS need_role \gset
\if :need_role
  \prompt 'syntax_world_app ke liye NAYA password banayein (yaad rakhein, kisi ko na batayein): ' app_pw
  -- CREATEDB sirf development ke liye: Prisma migrate ko "shadow database" chahiye hota hai.
  CREATE ROLE syntax_world_app LOGIN PASSWORD :'app_pw' NOSUPERUSER NOCREATEROLE CREATEDB;
  \echo 'Role syntax_world_app bana.'
\else
  \echo 'Role syntax_world_app pehle se hai - skip.'
\endif

-- Asli development database
SELECT NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'syntax_world_erp') AS need_db \gset
\if :need_db
  CREATE DATABASE syntax_world_erp OWNER syntax_world_app ENCODING 'UTF8' TEMPLATE template0;
  \echo 'Database syntax_world_erp bana.'
\else
  \echo 'Database syntax_world_erp pehle se hai - skip.'
\endif

-- Sirf automated tests ke liye (tests isi ko saaf karte hain, asli data ko kabhi nahi)
SELECT NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'syntax_world_erp_test') AS need_test \gset
\if :need_test
  CREATE DATABASE syntax_world_erp_test OWNER syntax_world_app ENCODING 'UTF8' TEMPLATE template0;
  \echo 'Database syntax_world_erp_test bana.'
\else
  \echo 'Database syntax_world_erp_test pehle se hai - skip.'
\endif

\connect syntax_world_erp
ALTER SCHEMA public OWNER TO syntax_world_app;
REVOKE ALL ON SCHEMA public FROM PUBLIC;

\connect syntax_world_erp_test
ALTER SCHEMA public OWNER TO syntax_world_app;
REVOKE ALL ON SCHEMA public FROM PUBLIC;

SELECT datname AS database, pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname LIKE 'syntax_world_erp%' ORDER BY 1;
\echo 'DONE: ab scripts\setup-backend-env.ps1 chalayein.'
