#!/usr/bin/env bash
set -euo pipefail

# Helper script to run Olympic CBT online using Cloudflare Quick Tunnel (cloudflared)
# Requires: node >= 18 and cloudflared (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)

DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$DIR"

PORT="${PORT:-18080}"
echo "Menjalankan Olympic CBT di port $PORT..."
node server.js &
SERVER_PID=$!
trap 'kill $SERVER_PID 2>/dev/null || true' EXIT

sleep 1
if ! command -v cloudflared >/dev/null 2>&1; then
  echo "cloudflared tidak ditemukan. Server berjalan secara lokal (LAN) saja."
  wait $SERVER_PID
  exit 0
fi

echo "Membuka Cloudflare Tunnel ke http://127.0.0.1:$PORT ..."
cloudflared tunnel --url "http://127.0.0.1:$PORT"
