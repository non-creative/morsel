#!/usr/bin/env bash
# Runs every Morsel check. From the Morsel folder:  bash tests/run_all.sh
# Needs: Node 18+, Python 3, and once:  pip install playwright && python3 -m playwright install chromium
set -u
cd "$(dirname "$0")/.."
fail=0
run() { echo; echo "━━ $1"; shift; "$@" || fail=1; }
run "Static checks"            python3 tests/static_check.py
run "Barcode unit tests"       node tests/barcode.test.mjs
run "AI proxy unit tests"      node tests/proxy.test.mjs
run "Browser: core flows"      python3 tests/e2e_core.py
run "Browser: storage and AI"  python3 tests/e2e_storage_ai.py
run "Browser: barcode lookup"  python3 tests/e2e_barcode.py
run "Browser: shared project"  python3 tests/e2e_shared_project.py
run "Browser: sync paging"     python3 tests/e2e_sync_paging.py
echo
if [ $fail -eq 0 ]; then echo "All test suites passed."; else echo "Some tests failed."; fi
exit $fail
