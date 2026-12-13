#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

if command -v python3 >/dev/null 2>&1; then
  python3 start.py
elif command -v python >/dev/null 2>&1; then
  python start.py
else
  echo ""
  echo "[HATA] Python 3 bulunamadı. Lütfen https://www.python.org/downloads/ veya 'brew install python' ile kurun."
  read -r -p "Kapatmak için Enter'a basın..."
  exit 1
fi
