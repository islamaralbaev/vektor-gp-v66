#!/bin/bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Bu fayl Mac uchun. Windows'da ios_loyihani_tayyorlash.bat dan foydalaning."
  exit 1
fi
if ! command -v node >/dev/null; then echo "Node.js 22+ kerak. README-IOS.md ni o'qing."; exit 1; fi
if [[ ! -f node_modules/@capacitor/ios/package.json ]]; then npm ci; fi
npm run ios:sync
npm run ios:open
