#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_DIR="$ROOT_DIR/web"
SERVER_DIR="$ROOT_DIR/server"

ensure_dependencies() {
  local dir="$1"
  if [[ ! -d "$dir/node_modules" ]]; then
    echo "Installing dependencies in $dir"
    (cd "$dir" && npm install)
  fi
}

start_process() {
  local name="$1"
  shift
  echo "Starting $name..."
  ("$@" & echo $! >"$ROOT_DIR/.${name}.pid")
}

cleanup() {
  echo "Stopping processes..."
  for pidfile in "$ROOT_DIR"/.web.pid "$ROOT_DIR"/.server.pid; do
    if [[ -f "$pidfile" ]]; then
      pid=$(cat "$pidfile" || true)
      if [[ -n "${pid:-}" ]]; then
        kill "$pid" 2>/dev/null || true
      fi
      rm -f "$pidfile"
    fi
  done
}

trap cleanup EXIT

ensure_dependencies "$WEB_DIR"
ensure_dependencies "$SERVER_DIR"

start_process "web" bash -c "cd '$WEB_DIR' && npm run dev"
start_process "server" bash -c "cd '$SERVER_DIR' && npm start"

wait
