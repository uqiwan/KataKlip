#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1
bash scripts/mac-tunnel.sh
read -r -p "Tekan Enter untuk menutup jendela ini..." _
