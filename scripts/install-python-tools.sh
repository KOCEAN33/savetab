#!/usr/bin/env bash
# Installs each named Python tool of .github/requirements into a venv of its own on the PATH of
# the later workflow steps, every package held to the hash its .txt file pins.
# --compile rewrites every .txt from its .in with uv, after a version change in an .in file.
set -euo pipefail
cd "$(dirname "$0")/../.github/requirements"

if [[ ${1:-} == --compile ]]; then
  for spec in *.in; do
    uv pip compile "$spec" --universal --python-version 3.12 --generate-hashes \
      --custom-compile-command "scripts/install-python-tools.sh --compile" -o "${spec%.in}.txt" -q
  done
  exit 0
fi

for tool in "$@"; do
  venv="$RUNNER_TEMP/$tool"
  python3 -m venv "$venv"
  "$venv/bin/pip" install --quiet --require-hashes --no-deps -r "$tool.txt"
  echo "$venv/bin" >>"$GITHUB_PATH"
done
