#!/usr/bin/env bash
# Builds Bookwise against the in-memory Supabase stand-in and runs the
# onboarding e2e test. Used by CI; works locally too: bash e2e/run-local.sh
set -euo pipefail
cd "$(dirname "$0")/.."
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
export NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.x
export NEXT_TELEMETRY_DISABLED=1
node e2e/mock-supabase.cjs > /tmp/bookwise-mock.log 2>&1 &
MOCK_PID=$!
npm run build
PORT=3000 npx next start > /tmp/bookwise-app.log 2>&1 &
APP_PID=$!
trap 'kill $MOCK_PID $APP_PID 2>/dev/null || true' EXIT
for i in $(seq 1 60); do
  curl -sf -o /dev/null http://localhost:3000/login && break
  sleep 1
done
node --no-warnings e2e/genres.test.mjs
node --no-warnings e2e/outline.test.mjs
node e2e/onboarding.e2e.cjs
node e2e/genres.e2e.cjs
node e2e/reader.e2e.cjs
