#!/usr/bin/env bash
# Fails unless the OIDC issuer accepts the server's login callback as a redirect URI, so a
# release that moves the callback does not deploy before the issuer's client lists it.
# Usage: check-login-redirect.sh <issuer> <client_id> <public_url>
set -euo pipefail
issuer=$1 client_id=$2 public_url=${3%/}

callback=$(yq '.paths | keys | .[] | select(test("/callback$"))' "$(dirname "$0")/../apps/server/api/openapi.yaml")
authorize=$(curl -sSf --max-time 10 "$issuer/.well-known/openid-configuration" | jq -r .authorization_endpoint)
# The RFC 7636 example challenge: the issuer only needs a well-formed one.
answer=$(curl -sS -o /dev/null --max-time 10 -w '%{http_code} %{redirect_url}' -G "$authorize" \
  --data-urlencode "client_id=$client_id" \
  --data-urlencode "redirect_uri=$public_url$callback" \
  --data-urlencode response_type=code \
  --data-urlencode scope=openid \
  --data-urlencode code_challenge=E9Melhoofsx3uVPCdW0nN2zdC8Yw3k0BMcHdUfjNs9s \
  --data-urlencode code_challenge_method=S256)

# RFC 6749 4.1.2.1: an issuer that does not know the redirect URI answers itself and never
# redirects, so a redirect to anything but an error means it took the URI.
read -r status location <<<"$answer"
if [[ $status != 30[23] || -z $location || $location == *error* ]]; then
  echo "$issuer refused redirect_uri $public_url$callback for client $client_id: $answer" >&2
  exit 1
fi
