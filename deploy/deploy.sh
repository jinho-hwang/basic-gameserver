#!/bin/bash
# Run from Git Bash on this PC: tests → upload to the Basic server → restart.
#   ./deploy/deploy.sh
set -e
HOST="${DEPLOY_HOST:-basic@117.52.74.208}"
KEY="${DEPLOY_KEY:-$HOME/.ssh/basic_deploy}"
SSH=(ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes "$HOST")

cd "$(dirname "$0")/.."
npm test

tar czf - package.json src deploy/run.sh | "${SSH[@]}" '
    set -e
    mkdir -p ~/othello-server && cd ~/othello-server
    rm -rf src
    tar xzf -
    chmod +x deploy/run.sh
    # crontab: on reboot, and every minute (restarts a dead process)
    # Keep any other cron entries. grep returns 1 on an empty crontab, so add || true
    ( crontab -l 2>/dev/null | grep -v "othello-server/deploy/run.sh" || true
      echo "@reboot $HOME/othello-server/deploy/run.sh >/dev/null 2>&1"
      echo "* * * * * $HOME/othello-server/deploy/run.sh >/dev/null 2>&1" ) | crontab -
    deploy/run.sh restart
    sleep 1
    tail -3 logs/server.log
'
