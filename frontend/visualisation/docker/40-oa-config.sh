#!/bin/sh
# Run by the nginx image's entrypoint when the container starts: writes the page's settings (config.js, described in
# public/config.js) from the environment, so one image runs anywhere.
#
#   API_BASE_URL            where the API's routes start, as the browser sees it                (/api/v1: this container's proxy)
#   REQUEST_TIMEOUT_MS      how long the page waits for each answer                             (30000)
#   API_CREDENTIALS         same-origin | include | omit: when the browser sends its cookies    (same-origin)
#   AUTH_TOKEN_STORAGE_KEY  the localStorage key under which the app that signs the analyst in keeps a bearer token;
#                           empty for none                                                      ()
#   SIGN_IN_URL             where to send the analyst when the API answers 401; {returnTo} in it becomes the page's
#                           address. Empty: the page only says to sign in                       ()
#
# A config.js mounted in its place (read-only) is left as it is.
set -eu
OUT="${OA_CONFIG_OUT:-/usr/share/nginx/html/config.js}"
fail() { echo "40-oa-config.sh: $*" >&2; exit 1; }
# a JavaScript string: backslashes and quotes escaped, line breaks dropped
str() { printf '"%s"' "$(printf '%s' "$1" | tr -d '\r\n' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g')"; }

API_BASE_URL="${API_BASE_URL:-/api/v1}"
REQUEST_TIMEOUT_MS="${REQUEST_TIMEOUT_MS:-30000}"
API_CREDENTIALS="${API_CREDENTIALS:-same-origin}"
AUTH_TOKEN_STORAGE_KEY="${AUTH_TOKEN_STORAGE_KEY:-}"
SIGN_IN_URL="${SIGN_IN_URL:-}"

case "$API_CREDENTIALS" in same-origin|include|omit) ;; *) fail "API_CREDENTIALS must be same-origin, include or omit (it is \"$API_CREDENTIALS\")" ;; esac
case "$REQUEST_TIMEOUT_MS" in ''|*[!0-9]*) fail "REQUEST_TIMEOUT_MS must be a whole number of milliseconds (it is \"$REQUEST_TIMEOUT_MS\")" ;; esac
if [ -n "$AUTH_TOKEN_STORAGE_KEY" ]; then token="() => localStorage.getItem($(str "$AUTH_TOKEN_STORAGE_KEY"))"; else token=null; fi

if [ -e "$OUT" ] && ! [ -w "$OUT" ]; then
  echo "40-oa-config.sh: $OUT cannot be written (mounted read-only?): leaving it as it is"
  exit 0
fi
cat > "$OUT" <<EOF
/* Written when the container started, from its environment (docker/40-oa-config.sh). */
window.OA_CONFIG = {
  apiBaseUrl: $(str "$API_BASE_URL"),
  requestTimeoutMs: $REQUEST_TIMEOUT_MS,
  credentials: $(str "$API_CREDENTIALS"),
  authToken: $token,
  signInUrl: $(str "$SIGN_IN_URL"),
};
EOF
echo "40-oa-config.sh: config.js written (API at $API_BASE_URL, cookies: $API_CREDENTIALS${AUTH_TOKEN_STORAGE_KEY:+, bearer token from localStorage[$AUTH_TOKEN_STORAGE_KEY]})"
