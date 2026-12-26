#!/usr/bin/env bash
# Builds cmd/savetab-e2e, the server the extension's e2e tests sync against, at the path given.
# The server runs on the database scripts/test-db.sh names, so this stops without one.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/test-db.sh

go build -o "$1" ./cmd/savetab-e2e
