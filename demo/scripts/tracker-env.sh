# shellcheck shell=bash
# Sourced by replay.sh and viewer.sh, after env.sh: the tracker the app's config names, the variables its adapter
# reads, pointed at the demo's stub, whose token is made at the first use, and that stub, started detached unless it
# already serves: it outlives the script that started it, so the replay and the viewer share it, and `pnpm demo:down`
# or the next fresh replay stops it.

tracker_of_config() {
  if grep -q "tracker: { type: 'jira'" "$1"; then echo jira; fi
  if grep -q "tracker: { type: 'github'" "$1"; then echo github; fi
  if grep -q "tracker: { type: 'asana'" "$1"; then echo asana; fi
}

# Warning: whatever the tracker, the GITHUB_TRACKER_* a contributor's shell names, such as this repo's .envrc, are
# unset: a run or a launch from the viewer must never move that board.
export_tracker_env() {
  unset GITHUB_TRACKER_REPO GITHUB_TRACKER_PROJECT
  case "$1" in
    jira)
      mkdir -p "$STATE_DIR"
      [ -s "$JIRA_TOKEN_FILE" ] || (umask 077 && openssl rand -hex 16 > "$JIRA_TOKEN_FILE")
      export JIRA_BASE_URL=http://127.0.0.1:7091 JIRA_EMAIL=demo@factory-demo.local JIRA_PROJECT=EXP
      JIRA_API_TOKEN="$(cat "$JIRA_TOKEN_FILE")"
      export JIRA_API_TOKEN
      ;;
    github)
      mkdir -p "$STATE_DIR"
      [ -s "$GITHUB_TOKEN_FILE" ] || (umask 077 && openssl rand -hex 16 > "$GITHUB_TOKEN_FILE")
      export GITHUB_TRACKER_REPO=acme/app GITHUB_TRACKER_PROJECT=acme/1 GITHUB_API_URL=http://127.0.0.1:7092
      GH_TOKEN="$(cat "$GITHUB_TOKEN_FILE")"
      export GH_TOKEN
      ;;
    asana)
      mkdir -p "$STATE_DIR"
      [ -s "$ASANA_TOKEN_FILE" ] || (umask 077 && openssl rand -hex 16 > "$ASANA_TOKEN_FILE")
      export ASANA_API_URL=http://127.0.0.1:7093 ASANA_PROJECT=1200000000000001
      ASANA_TOKEN="$(cat "$ASANA_TOKEN_FILE")"
      export ASANA_TOKEN
      ;;
  esac
}

tracker_stub_probe() {
  case "$1" in
    jira) echo "$JIRA_BASE_URL/__issues" ;;
    github) echo "$GITHUB_API_URL/__issues" ;;
    asana) echo "$ASANA_API_URL/__tasks" ;;
  esac
}

tracker_stub_serves() {
  curl -fsS "$(tracker_stub_probe "$1")" >/dev/null 2>&1
}

start_tracker_stub() {
  tracker_stub_serves "$1" && return 0
  mkdir -p "$STATE_DIR"
  nohup node "$DEMO_DIR/scripts/stubs/$1-stub.mjs" >"$STATE_DIR/$1-stub.log" 2>&1 &
  echo $! > "$STATE_DIR/$1-stub.pid"
  for _ in $(seq 1 50); do tracker_stub_serves "$1" && break; sleep 0.1; done
  curl -fsS "$(tracker_stub_probe "$1")" >/dev/null
}

# Warning: a pidfile outlives its stub, and the system may give its PID to another process: only a process whose command
# line runs the stub's script is killed.
kill_tracker_stub() {
  local pid
  pid="$(cat "$STATE_DIR/$1-stub.pid" 2>/dev/null || true)"
  if [ -n "$pid" ] && ps -o args= -p "$pid" 2>/dev/null | grep -q "$1-stub.mjs"; then kill "$pid" 2>/dev/null || true; fi
  rm -f "$STATE_DIR/$1-stub.pid"
}

stop_tracker_stub() {
  kill_tracker_stub "$1"
  for _ in $(seq 1 50); do tracker_stub_serves "$1" || return 0; sleep 0.1; done
  return 1
}
