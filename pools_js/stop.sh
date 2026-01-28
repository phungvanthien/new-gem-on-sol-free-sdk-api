#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

if [[ ! -f ".pid" ]]; then
  echo "No .pid file found. Nothing to stop."
  exit 0
fi

PID="$(cat .pid || true)"
if [[ -z "${PID}" ]]; then
  echo "Empty .pid file. Removing."
  rm -f .pid
  exit 0
fi

if kill -0 "${PID}" 2>/dev/null; then
  echo "Stopping pid=${PID}..."
  # Kill children first (tsx/node), then the parent (npm)
  if command -v pgrep >/dev/null 2>&1; then
    CHILDREN="$(pgrep -P "${PID}" || true)"
    if [[ -n "${CHILDREN}" ]]; then
      echo "Stopping children: ${CHILDREN}"
      kill ${CHILDREN} || true
    fi
  fi
  kill "${PID}" || true
  sleep 1
  if kill -0 "${PID}" 2>/dev/null; then
    echo "Force killing pid=${PID}..."
    kill -9 "${PID}" || true
  fi
else
  echo "Process pid=${PID} not running."
fi

rm -f .pid
echo "Stopped."

