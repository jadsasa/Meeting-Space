#!/usr/bin/env bash
# ตรวจ syntax ของ JavaScript ทั้งหน้าเว็บ (public/js) และ Worker (worker/src)
set -e
tmp=$(mktemp -d)
fail=0
for f in $(find public/js worker/src worker/test -name '*.js'); do
  cp "$f" "$tmp/check.mjs"
  if ! node --check "$tmp/check.mjs" 2>"$tmp/err"; then echo "✗ $f"; sed 's#'"$tmp"'/check.mjs#'"$f"'#' "$tmp/err" | head -5; fail=1; fi
done
rm -rf "$tmp"
[ $fail = 0 ] && echo "✓ syntax OK"
exit $fail
