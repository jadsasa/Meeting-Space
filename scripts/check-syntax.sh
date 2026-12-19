#!/usr/bin/env bash
# ตรวจ syntax ของ JavaScript ฝั่ง frontend (ES Modules) และ functions
set -e
tmp=$(mktemp -d)
fail=0
for f in $(find public/js -name '*.js' ! -name 'firebase-config.js') scripts/*.mjs functions/index.js functions/src/*.js functions/src/**/*.js api/*.js api/**/*.js; do
  [ -f "$f" ] || continue
  cp "$f" "$tmp/check.mjs"
  if ! node --check "$tmp/check.mjs" 2>"$tmp/err"; then echo "✗ $f"; sed 's#'"$tmp"'/check.mjs#'"$f"'#' "$tmp/err" | head -5; fail=1; fi
done
rm -rf "$tmp"
[ $fail = 0 ] && echo "✓ syntax OK"
exit $fail
