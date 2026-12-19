#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1
bash scripts/mac-local.sh
read -r -p "Tekan Enter untuk menutup jendela ini..." _
