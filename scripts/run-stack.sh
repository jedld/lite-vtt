#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_DIR="$ROOT_DIR/web"
SERVER_DIR="$ROOT_DIR/server"
VENV_DIR="$ROOT_DIR/.venv"

ensure_node_dependencies() {
  local dir="$1"
  if [[ ! -d "$dir/node_modules" ]]; then
    echo "Installing dependencies in $dir"
    (cd "$dir" && npm install)
  fi
}

ensure_python_venv() {
  if [[ ! -d "$VENV_DIR" ]]; then
    echo "Creating Python virtual environment..."
    python3 -m venv "$VENV_DIR"
  fi
  
  # Check if flask is installed
  if ! "$VENV_DIR/bin/python" -c "import flask" 2>/dev/null; then
    echo "Installing Python dependencies..."
    "$VENV_DIR/bin/pip" install -r "$ROOT_DIR/requirements.txt"
  fi
}

assert_port_free() {
  local port="$1"
  local label="$2"

  if ! command -v lsof >/dev/null 2>&1; then
    return
  fi

  if lsof -ti -s TCP:LISTEN -i :"$port" >/dev/null 2>&1; then
    echo "Cannot start $label because port $port is already in use." >&2
    echo "Run 'lsof -i :$port' to identify the process and stop it before rerunning this script." >&2
    exit 1
  fi
}

start_process() {
  local name="$1"
  shift
  echo "Starting $name..."
  "$@" &
  local pid=$!
  echo $pid >"$ROOT_DIR/.${name}.pid"
}

cleanup() {
  echo "Stopping processes..."
  for pidfile in "$ROOT_DIR"/.web.pid "$ROOT_DIR"/.server.pid "$ROOT_DIR"/.image-processor.pid; do
    if [[ -f "$pidfile" ]]; then
      pid=$(cat "$pidfile" || true)
      if [[ -n "${pid:-}" ]]; then
        kill "$pid" 2>/dev/null || true
      fi
      rm -f "$pidfile"
    fi
  done
}

cleanup
trap cleanup EXIT

ensure_node_dependencies "$WEB_DIR"
ensure_node_dependencies "$SERVER_DIR"
ensure_python_venv

DEV_HOST="0.0.0.0"
DEV_PORT="${VITE_PORT:-5001}"
IMAGE_PROCESSOR_PORT="${IMAGE_PROCESSOR_PORT:-5002}"

assert_port_free "$DEV_PORT" "Vite dev server"
assert_port_free 4000 "Lite VTT API"
assert_port_free "$IMAGE_PROCESSOR_PORT" "Image Processor API"

start_process "image-processor" bash -c "cd '$ROOT_DIR' && source '$VENV_DIR/bin/activate' && python image_processor_api.py"
start_process "web" bash -c "cd '$WEB_DIR' && npm run dev -- --host $DEV_HOST --port $DEV_PORT"
start_process "server" bash -c "cd '$SERVER_DIR' && npm start"

wait
