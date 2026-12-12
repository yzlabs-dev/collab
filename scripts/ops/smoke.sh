#!/usr/bin/env bash
#
# Production smoke test. Checks the public health endpoint, the SPA shell, the
# PWA manifest, the JSON 404 for unknown API paths, and the security headers
# from docs/AUTH_AND_PERMISSIONS.md section 10.
#
# Usage:
#   BASE_URL=https://collab.yzlabs.dev ./scripts/ops/smoke.sh
#   SMOKE_RETRIES=12 SMOKE_DELAY_SECONDS=10 ./scripts/ops/smoke.sh
#   SMOKE_EXPECT_PRODUCTION=1 ./scripts/ops/smoke.sh
#
# Environment:
#   BASE_URL                 Origin to test (default https://collab.yzlabs.dev).
#   SMOKE_RETRIES            Total attempts (default 1).
#   SMOKE_DELAY_SECONDS      Seconds between attempts (default 5).
#   SMOKE_EXPECT_PRODUCTION  When 1, also assert the OpenAPI document is 404.
#
# Requires curl and a POSIX awk.

set -euo pipefail

BASE_URL="${1:-${BASE_URL:-https://collab.yzlabs.dev}}"
BASE_URL="${BASE_URL%/}"
SMOKE_RETRIES="${SMOKE_RETRIES:-1}"
SMOKE_DELAY_SECONDS="${SMOKE_DELAY_SECONDS:-5}"
SMOKE_EXPECT_PRODUCTION="${SMOKE_EXPECT_PRODUCTION:-0}"

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"
  exit 0
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
HEADERS="$TMP_DIR/headers"
BODY="$TMP_DIR/body"

STATUS=''

pass() {
  printf 'ok   %s\n' "$*"
}

fail() {
  printf 'FAIL %s\n' "$*" >&2
  return 1
}

fetch() {
  local path="$1"
  : >"$HEADERS"
  : >"$BODY"
  STATUS="$(curl -sS --max-time 20 -D "$HEADERS" -o "$BODY" -w '%{http_code}' "${BASE_URL}${path}")" ||
    {
      fail "GET ${path} failed (network or timeout)"
      return 1
    }
}

header_value() {
  local name
  name="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')"
  tr -d '\r' <"$HEADERS" |
    awk -F':' -v name="$name" 'tolower($1) == name { sub(/^[^:]*:[[:space:]]*/, ""); print; exit }'
}

expect_status() {
  local expected="$1" label="$2"
  [[ "$STATUS" == "$expected" ]] || {
    fail "${label} returned HTTP ${STATUS}, expected ${expected}"
    return 1
  }
}

expect_content_type() {
  local needle="$1" label="$2" value
  value="$(header_value content-type)"
  [[ "$value" == *"$needle"* ]] || {
    fail "${label} content-type is '${value}', expected it to contain '${needle}'"
    return 1
  }
}

expect_header_contains() {
  local name="$1" needle="$2" label="$3" value
  value="$(header_value "$name")"
  [[ -n "$value" ]] || {
    fail "${label} is missing the ${name} header"
    return 1
  }
  [[ "$value" == *"$needle"* ]] || {
    fail "${label} ${name}='${value}', expected it to contain '${needle}'"
    return 1
  }
}

check_security_headers() {
  local label="$1" csp script_src

  csp="$(header_value content-security-policy)"
  [[ -n "$csp" ]] || {
    fail "${label} is missing Content-Security-Policy"
    return 1
  }
  [[ "$csp" == *"default-src 'self'"* ]] ||
    {
      fail "${label} CSP is missing default-src 'self'"
      return 1
    }
  [[ "$csp" == *"frame-ancestors 'none'"* ]] ||
    {
      fail "${label} CSP is missing frame-ancestors 'none'"
      return 1
    }
  [[ "$csp" == *"base-uri 'self'"* ]] ||
    {
      fail "${label} CSP is missing base-uri 'self'"
      return 1
    }

  # Reject 'unsafe-inline' specifically in script-src. style-src legitimately
  # needs it for the Svelte build.
  script_src="${csp#*script-src }"
  script_src="${script_src%%;*}"
  [[ "$script_src" != *"'unsafe-inline'"* ]] ||
    {
      fail "${label} CSP script-src contains 'unsafe-inline': ${script_src}"
      return 1
    }

  expect_header_contains strict-transport-security 'max-age=63072000' "$label" || return 1
  expect_header_contains x-content-type-options 'nosniff' "$label" || return 1
  expect_header_contains referrer-policy 'no-referrer' "$label" || return 1
  expect_header_contains permissions-policy 'camera=()' "$label" || return 1
}

run_checks() {
  local manifest_type

  # 1. Health, including D1 reachability.
  fetch /api/v1/health || return 1
  expect_status 200 'GET /api/v1/health' || return 1
  expect_content_type 'application/json' 'GET /api/v1/health' || return 1
  grep -Eq '"ok"[[:space:]]*:[[:space:]]*true' "$BODY" || {
    fail 'health response does not contain "ok": true'
    return 1
  }
  check_security_headers 'health response' || return 1
  pass 'health: 200, ok=true, security headers'

  # 2. SPA shell.
  fetch / || return 1
  expect_status 200 'GET /' || return 1
  expect_content_type 'text/html' 'GET /' || return 1
  grep -q '<html' "$BODY" || {
    fail 'GET / did not return the SPA HTML shell'
    return 1
  }
  grep -q 'manifest.webmanifest' "$BODY" || {
    fail 'SPA HTML does not link the web manifest'
    return 1
  }
  check_security_headers 'SPA response' || return 1
  pass 'SPA shell: 200, HTML, manifest link, security headers'

  # 3. Web app manifest.
  fetch /manifest.webmanifest || return 1
  expect_status 200 'GET /manifest.webmanifest' || return 1
  manifest_type="$(header_value content-type)"
  [[ "$manifest_type" == *'application/manifest+json'* || "$manifest_type" == *'application/json'* ]] || {
    fail "manifest content-type is '${manifest_type}', expected JSON"
    return 1
  }
  grep -Eq '"name"[[:space:]]*:[[:space:]]*"collab"' "$BODY" || {
    fail 'manifest does not declare name "collab"'
    return 1
  }
  grep -Eq '"start_url"[[:space:]]*:[[:space:]]*"/"' "$BODY" || {
    fail 'manifest does not declare start_url "/"'
    return 1
  }
  pass 'manifest: 200, JSON, name=collab, start_url=/'

  # 4. Unknown API paths stay JSON; they must not fall through to the SPA.
  fetch /api/v1/smoke-does-not-exist || return 1
  expect_status 404 'unknown API path' || return 1
  expect_content_type 'application/json' 'unknown API path' || return 1
  grep -Eq '"code"[[:space:]]*:[[:space:]]*"not_found"' "$BODY" || {
    fail 'unknown API path did not return the not_found JSON envelope'
    return 1
  }
  check_security_headers 'API 404 response' || return 1
  pass 'unknown API path: 404, JSON not_found, security headers'

  # 5. Production-only guard: test/debug routes must be absent.
  if [[ "$SMOKE_EXPECT_PRODUCTION" == '1' ]]; then
    fetch /api/v1/openapi.json || return 1
    expect_status 404 'GET /api/v1/openapi.json' || return 1
    pass 'OpenAPI document: 404 in production'
  fi
}

attempt=1
while true; do
  printf 'Smoke testing %s (attempt %d/%d)\n' "$BASE_URL" "$attempt" "$SMOKE_RETRIES"
  if run_checks; then
    printf '\nSmoke test passed for %s\n' "$BASE_URL"
    exit 0
  fi

  if ((attempt >= SMOKE_RETRIES)); then
    printf '\nSmoke test failed for %s after %d attempt(s)\n' "$BASE_URL" "$attempt" >&2
    exit 1
  fi

  attempt=$((attempt + 1))
  printf 'Retrying in %s second(s)...\n\n' "$SMOKE_DELAY_SECONDS" >&2
  sleep "$SMOKE_DELAY_SECONDS"
done
