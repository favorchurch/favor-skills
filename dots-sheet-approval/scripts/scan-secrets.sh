#!/usr/bin/env bash
# Lightweight secret scan for this module. Uses gitleaks when installed; otherwise a pattern scan.
# Exit non-zero on any finding. Test files use clearly fake values listed in ALLOW below.
set -euo pipefail
cd "$(dirname "$0")/.."
if command -v gitleaks >/dev/null 2>&1; then
  gitleaks detect --no-git --source . --redact && echo "gitleaks: clean" && exit 0
fi
ALLOW='test-only-hmac-key-not-a-secret|dot-test-credential-0123456789-abcdef|other-credential-0123456789-abcdefg|hunter2'
PATTERNS='AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|ya29\.[0-9A-Za-z_-]{20,}|AIza[0-9A-Za-z_-]{35}|xox[abp]-[0-9A-Za-z-]{10,}|gh[pousr]_[0-9A-Za-z]{30,}|"private_key"|client_secret|AUTH_ACCESS_TOKEN|/macros/s/[A-Za-z0-9_-]{20,}/exec|docs\.google\.com/spreadsheets/d/[A-Za-z0-9_-]{20,}'
hits=$(grep -RInE "$PATTERNS" . --exclude-dir=node_modules --exclude=scan-secrets.sh | grep -vE "$ALLOW" || true)
if [ -n "$hits" ]; then echo "POSSIBLE SECRETS:"; echo "$hits"; exit 1; fi
echo "pattern scan: clean (gitleaks not installed)"
