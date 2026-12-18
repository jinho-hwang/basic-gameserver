#!/bin/bash
# Starts, stops or restarts the Othello server on the host. crontab runs it every minute.
#   run.sh           start it if it is not running (crontab)
#   run.sh restart   restart it (after a deploy)
#   run.sh stop      stop it
#   run.sh status    show players, rooms and games (--watch refreshes, --json for raw data)
APP="$HOME/othello-server"
export PATH="$HOME/.local/node/bin:$PATH"
export PORT="${PORT:-9000}"
# Host-only settings (TLS certificate paths and so on) live in server.env, not in git
[ -f "$APP/server.env" ] && set -a && . "$APP/server.env" && set +a
LOG="$APP/logs/server.log"
PIDF="$APP/server.pid"
mkdir -p "$APP/logs"

running() {
    [ -f "$PIDF" ] || return 1
    local pid
    pid=$(cat "$PIDF")
    kill -0 "$pid" 2>/dev/null && grep -q "src/index.js" "/proc/$pid/cmdline" 2>/dev/null
}

stop() {
    if running; then
        kill "$(cat "$PIDF")"
        for _ in 1 2 3 4 5 6 7 8 9 10; do running || break; sleep 0.5; done
        running && kill -9 "$(cat "$PIDF")"
        echo "$(date '+%F %T') stopped" >> "$LOG"
    fi
    rm -f "$PIDF"
}

start() {
    running && return 0
    # Rotate the log once it passes 10MB
    if [ -f "$LOG" ] && [ "$(stat -c%s "$LOG")" -gt 10485760 ]; then
        cp "$LOG" "$LOG.1"
        : > "$LOG"
    fi
    cd "$APP" || exit 1
    nohup node src/index.js >> "$LOG" 2>&1 < /dev/null &
    echo $! > "$PIDF"
    echo "$(date '+%F %T') started pid $!" >> "$LOG"
}

case "$1" in
    stop) stop ;;
    restart) stop; start ;;
    status) shift; cd "$APP" && exec node src/status.js "$@" ;;
    *) start ;;
esac
