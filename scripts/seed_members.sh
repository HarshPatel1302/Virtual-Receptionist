#!/usr/bin/env bash
# -----------------------------------------------------------------------------
# seed_members.sh — push member_details.json to a deployed kiosk backend
#
# Usage:
#   ./scripts/seed_members.sh                         # seeds https://virtualrp.cubeone.in
#   API=https://virtualrp.cubeone.in                  # default base URL
#   KIOSK_USER=<phone>    KIOSK_PASS=<pw>             # passed via env
#   FILE=member_details.json                          # optional override
#   ./scripts/seed_members.sh
#
# (KIOSK_USER / KIOSK_PASS chosen instead of USERNAME / PASSWORD because
#  some shells preset USERNAME from the login name, which would shadow
#  whatever you tried to pass.)
#
# What it does:
#   1. POST {username, password} to $API/auth-api/login → reads `token` from
#      the JSON response.
#   2. POST the member_details.json body to $API/reload-data with that token.
#   3. GET $API/health to confirm `totalMembers` > 0.
#
# Why this script exists:
#   The kiosk backend loads its member roster from Redis (cache) or the
#   on-disk member_details.json. Server deploys ship without the JSON
#   file, so on a fresh deploy `find_member` returns nothing until somebody
#   seeds the roster manually. This script does that in one command.
#
# Safety:
#   Reads credentials from the environment, never echoes them. Token is
#   captured into a local variable and never printed. The members JSON is
#   posted with `--data-binary @file` so trailing-whitespace / encoding
#   stays intact.
# -----------------------------------------------------------------------------

set -euo pipefail

API="${API:-https://virtualrp.cubeone.in}"
FILE="${FILE:-member_details.json}"
KIOSK_USER="${KIOSK_USER:?KIOSK_USER env var required (e.g. 919028431000)}"
KIOSK_PASS="${KIOSK_PASS:?KIOSK_PASS env var required}"

if [[ ! -f "$FILE" ]]; then
  echo "ERROR: $FILE not found in current directory." >&2
  echo "  → Run this from the repo root, or set FILE=/path/to/member_details.json" >&2
  exit 1
fi

# ---- 1. login ---------------------------------------------------------------
echo "[seed] Authenticating to $API/auth-api/login as $KIOSK_USER …"
LOGIN_RESPONSE=$(curl -sS -m 15 -X POST "$API/auth-api/login" \
  -H "Content-Type: application/json" \
  -d "{\"username\":\"$KIOSK_USER\",\"password\":\"$KIOSK_PASS\"}")

# The upstream auth API returns the token under data.access_token, not top
# level. Match either shape so this script works against both:
#   { "token": "..." }                   (local mock-login path)
#   { "data": { "access_token": "..." }} (upstream society auth path)
TOKEN=$(printf '%s' "$LOGIN_RESPONSE" \
  | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')
if [[ -z "$TOKEN" ]]; then
  TOKEN=$(printf '%s' "$LOGIN_RESPONSE" \
    | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
fi
if [[ -z "$TOKEN" ]]; then
  echo "ERROR: login did not return a token. Response was:" >&2
  echo "$LOGIN_RESPONSE" >&2
  exit 2
fi
echo "[seed] Token obtained (length=${#TOKEN})."

# ---- 2. seed ---------------------------------------------------------------
COUNT=$(grep -o '"member_ids"' "$FILE" | wc -l | tr -d ' ')
echo "[seed] Posting $FILE (~$COUNT members) to $API/reload-data …"
RELOAD_RESPONSE=$(curl -sS -m 60 -X POST "$API/reload-data" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary "@$FILE")

echo "[seed] reload-data response:"
echo "$RELOAD_RESPONSE"
echo

# ---- 3. verify -------------------------------------------------------------
echo "[seed] Verifying via $API/health …"
HEALTH=$(curl -sS -m 10 "$API/health")
echo "$HEALTH"

# Extract totalMembers
TOTAL=$(printf '%s' "$HEALTH" | sed -n 's/.*"totalMembers":\([0-9]*\).*/\1/p')
if [[ -n "$TOTAL" && "$TOTAL" -gt 0 ]]; then
  echo
  echo "[seed] ✓ Success — server reports $TOTAL members loaded."
  exit 0
fi

echo
echo "[seed] ✗ totalMembers is still 0 — reload may have failed silently." >&2
exit 3
