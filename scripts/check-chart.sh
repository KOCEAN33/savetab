#!/usr/bin/env bash
# Lints charts/savetab, holds its values to values.schema.json, and holds its rendered objects to the
# policies in charts/savetab/policy.
set -euo pipefail
cd "$(dirname "$0")/../charts/savetab"

# Lint and template fail on a value the schema refuses.
helm lint --strict . -f ci/lint-values.yaml
if out=$(helm template savetab . -f ci/lint-values.yaml --set image.tagg=x 2>&1) || ! grep -q "'tagg' not allowed" <<<"$out"; then
  echo "values.schema.json did not refuse the misspelled key image.tagg: $out"; exit 1
fi
conftest verify -p policy
helm template savetab . -f ci/lint-values.yaml | conftest test -p policy -
