#!/usr/bin/env bash
# Builds a throwaway database from the migrations and tests the access rules.
# Needs Postgres 15 or newer, and a login that can create databases and roles (set PGHOST, PGUSER and so on).
set -euo pipefail
cd "$(dirname "$0")/.."
db="timestable_test_$$"
createdb "$db"
clean() { dropdb --force "$db"; psql -qd postgres -c 'drop role if exists anon, authenticated, service_role'; }
trap clean EXIT
psql -qXd "$db" -v ON_ERROR_STOP=1 -f tests/stand-in.sql
for file in migrations/*.sql; do psql -qXd "$db" -v ON_ERROR_STOP=1 -f "$file"; done
psql -qXd "$db" -f tests/access.sql
