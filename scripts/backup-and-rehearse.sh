#!/usr/bin/env bash
set -euo pipefail

# PostgreSQL Backup & Safe Test-Database Restore Rehearsal
# Usage:
#   SOURCE_DB="bedsheet_store" TEST_DB="bedsheet_store_restore_test" ./scripts/backup-and-rehearse.sh
# Or with full URIs passed via environment (never printed to stdout):
#   SOURCE_DB_URL="..." TEST_DB_ADMIN_URL="..." TEST_DB_NAME="bedsheet_store_restore_test" ./scripts/backup-and-rehearse.sh
#
# Safety guarantees:
# - Never modifies SOURCE_DB.
# - Never prints credentials or connection strings.
# - Restores only into TEST_DB and verifies _prisma_migrations and core table counts.

SOURCE_DB="${SOURCE_DB:-bedsheet_store}"
TEST_DB="${TEST_DB:-bedsheet_store_restore_test}"
PGHOST="${PGHOST:-localhost}"
PGPORT="${PGPORT:-5432}"
KEEP_TEST_DB="${KEEP_TEST_DB:-false}"

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TMP_DIR="$(mktemp -d)"
DUMP_FILE="${TMP_DIR}/${SOURCE_DB}_${TIMESTAMP}.dump"

cleanup() {
  rm -rf "${TMP_DIR}"
  if [ "${KEEP_TEST_DB}" != "true" ]; then
    if [ -n "${TEST_DB_ADMIN_URL:-}" ]; then
      psql "${TEST_DB_ADMIN_URL}" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"${TEST_DB}\" WITH (FORCE);" >/dev/null 2>&1 || true
    else
      psql -h "${PGHOST}" -p "${PGPORT}" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"${TEST_DB}\" WITH (FORCE);" >/dev/null 2>&1 || true
    fi
  fi
}
trap cleanup EXIT

echo "[backup-rehearsal] Dumping source database into temporary custom-format archive..."
if [ -n "${SOURCE_DB_URL:-}" ]; then
  pg_dump --format=custom --no-owner --no-privileges --dbname="${SOURCE_DB_URL}" --file="${DUMP_FILE}"
else
  pg_dump -h "${PGHOST}" -p "${PGPORT}" --format=custom --no-owner --no-privileges --dbname="${SOURCE_DB}" --file="${DUMP_FILE}"
fi

DUMP_BYTES="$(wc -c < "${DUMP_FILE}" | tr -d ' ')"
echo "[backup-rehearsal] Backup dump created (${DUMP_BYTES} bytes)."

echo "[backup-rehearsal] Recreating isolated scratch database (${TEST_DB})..."
if [ -n "${TEST_DB_ADMIN_URL:-}" ]; then
  psql "${TEST_DB_ADMIN_URL}" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"${TEST_DB}\" WITH (FORCE);" >/dev/null
  psql "${TEST_DB_ADMIN_URL}" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"${TEST_DB}\";" >/dev/null
  TARGET_URL="${TEST_DB_URL:-}"
  if [ -z "${TARGET_URL}" ]; then
    TARGET_URL="$(node -e 'const u = new URL(process.env.TEST_DB_ADMIN_URL); u.pathname = "/" + process.env.TEST_DB; process.stdout.write(u.toString());')"
  fi
  echo "[backup-rehearsal] Restoring backup into ${TEST_DB}..."
  pg_restore --no-owner --no-privileges --exit-on-error --dbname="${TARGET_URL}" "${DUMP_FILE}"
  echo "[backup-rehearsal] Verifying schema migrations and core table row counts..."
  psql "${TARGET_URL}" -v ON_ERROR_STOP=1 -c "
    SELECT count(*) AS applied_migrations FROM \"_prisma_migrations\" WHERE finished_at IS NOT NULL;
    SELECT
      (SELECT count(*) FROM \"Product\") AS products,
      (SELECT count(*) FROM \"Order\") AS orders,
      (SELECT count(*) FROM \"Payment\") AS payments,
      (SELECT count(*) FROM \"Shipment\") AS shipments,
      (SELECT count(*) FROM \"AuditLog\") AS audit_logs;
  "
else
  psql -h "${PGHOST}" -p "${PGPORT}" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"${TEST_DB}\" WITH (FORCE);" >/dev/null
  psql -h "${PGHOST}" -p "${PGPORT}" -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"${TEST_DB}\";" >/dev/null
  echo "[backup-rehearsal] Restoring backup into ${TEST_DB}..."
  pg_restore -h "${PGHOST}" -p "${PGPORT}" --no-owner --no-privileges --exit-on-error --dbname="${TEST_DB}" "${DUMP_FILE}"
  echo "[backup-rehearsal] Verifying schema migrations and core table row counts..."
  psql -h "${PGHOST}" -p "${PGPORT}" -d "${TEST_DB}" -v ON_ERROR_STOP=1 -c "
    SELECT count(*) AS applied_migrations FROM \"_prisma_migrations\" WHERE finished_at IS NOT NULL;
    SELECT
      (SELECT count(*) FROM \"Product\") AS products,
      (SELECT count(*) FROM \"Order\") AS orders,
      (SELECT count(*) FROM \"Payment\") AS payments,
      (SELECT count(*) FROM \"Shipment\") AS shipments,
      (SELECT count(*) FROM \"AuditLog\") AS audit_logs;
  "
fi

echo "[backup-rehearsal] Restore rehearsal succeeded."
