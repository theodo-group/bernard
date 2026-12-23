#!/usr/bin/env bash
# Replays the demo end to end: deletes the previous run's workspaces, resets the app's repository to its
# state before the feature, and runs the expense-reports feature through the factory. The app's telemetry writes
# the trace and every session's log to demo/runs/<date>/, and a summary lands next to them.
# With --resume, resumes instead the feature from its records (ADR-0020), after a replay that stopped: the app's
# repository and the workspaces stay as that replay left them.
# With --local, `bernard run` and `bernard resume` start the feature's run session, a process of its own in the app's
# checkout, and return at once: the script shows `bernard status` marking the feature running, then follows the run
# with `bernard attach` until it ends, the run's code being the replay's.
# With --handoffs, prints each step's handoff under its result line (ADR-0025).
# With --harness copilot, runs every step as a GitHub Copilot session instead of Claude Code (ADR-0026).
# With --gates, the human-review gates block instead of deciding and logging: the run stalls at the first ticket's
# gate, and prints the command that answers it. With --resume, the human event flags (--approve,
# --request-changes, --retry, --answer, --ticket) go to bernard resume (ADR-0007). On Coder, a run that ends undone
# stops the feature's workspace, <feature>-plan, and deletes none (ADR-0082): the replay prints it stopped once the run
# has stalled, and fails when it is deleted or still runs 4 min later; a resume prints it stopped before, and fails
# unless its build number moved by a start and a stop.
# With --local, runs it on the local runner instead of Coder (ADR-0030): the feature and each ticket in a worktree of
# the app's checkout, each with a database of its own on one shared Postgres. A resumed run keeps the runner it had.
# With --tracker jira, starts the feature from the Jira issue EXP-1 of a local Jira REST stub: the feature
# exp-1. The plan names no ticket key: the run creates the tickets' issues under EXP-1, EXP-8 first, and links their
# dependencies, then the issues move as the run goes on. It first shows the two startup errors, a missing JIRA_*
# variable and a status no transition reaches, and prints the stub's issues, their moves and their links at the end. A
# resumed run keeps the tracker it had.
# With --tracker github, starts the feature from the issue 1 of a local GitHub stub, the feature issue-1. The run
# creates the tickets' issues as sub-issues of the issue 1, linked by _blocked by_, then their cards move on the
# stub's project board as the run goes on. It first shows the two startup errors, a missing GITHUB_TRACKER_* variable
# and an option the board lacks, and prints the board's items and the history of their moves at the end.
# With --tracker asana, starts the feature from the task 1200000000000101 of a local Asana stub, the feature
# task-1200000000000101. The run creates the tickets' tasks as subtasks of that task, tagged `bernard`, and makes each
# one depend on its blocker, then they move through the project's sections and its `Stage` field as the run goes on.
# It first shows the two startup errors, a missing ASANA_PROJECT and a section the project lacks, and prints the
# stub's tasks, their sections, fields and moves, then their dependencies at the end.
# With --records mongodb, stores the records in a MongoDB container, a single-node replica set, instead of on the
# bernard/records branch (ADR-0063): the app's config names the adapter and the run reads the URI from
# BERNARD_RECORDS_MONGODB_URI. A resumed run keeps the store it had.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
source "$(dirname "${BASH_SOURCE[0]}")/tracker-env.sh"
FEATURE=expense-reports

USAGE="usage: replay.sh [--resume [--ticket <id>] [--approve | --request-changes <feedback> | --retry | --answer <id>=<text>...]]
                 [--gates] [--handoffs] [--harness claude-code|copilot] [--local] [--tracker jira|github|asana] [--records branch|mongodb] [--pipeline feature|bugfix]"
command=run
handoffs=()
harness=
gates=
local=false
tracker=
records=
pipeline=()
answer=()
while [ $# -gt 0 ]; do
  case "$1" in
    --resume) command=resume ;;
    --handoffs) handoffs=(--handoffs) ;;
    --harness) harness="${2:-}"; shift ;;
    --gates) gates=1 ;;
    --approve | --retry) answer+=("$1") ;;
    --request-changes | --answer | --ticket) answer+=("$1" "${2:-}"); shift ;;
    --pipeline) pipeline=(--pipeline "${2:-}"); shift ;;
    --local) local=true ;;
    --tracker) tracker="${2:-}"; shift; case "$tracker" in jira | github | asana) ;; *) echo "$USAGE" >&2; exit 2 ;; esac ;;
    --records) records="${2:-}"; shift; case "$records" in branch | mongodb) ;; *) echo "$USAGE" >&2; exit 2 ;; esac ;;
    *) echo "$USAGE" >&2; exit 2 ;;
  esac
  shift
done

[ "$command" = run ] || [ ${#pipeline[@]} -eq 0 ] || { echo "✗ a run resumes on the pipeline it started with: drop --pipeline" >&2; exit 2; }
[ "$command" = resume ] || [ ${#answer[@]} -eq 0 ] || { echo "✗ ${answer[0]} answers a stalled replay: add --resume" >&2; exit 2; }

work="$STATE_DIR/app"
config="$work/.factory/factory.config.ts"
pipelines="$work/.factory/pipelines.ts"
if [ "$command" = resume ]; then
  [ -z "$gates" ] || { echo "✗ a run resumes on the gates it started with: drop --gates" >&2; exit 2; }
  [ -z "$harness" ] || { echo "✗ a run resumes on the harness it started with: drop --harness" >&2; exit 2; }
  [ -f "$config" ] || { echo "✗ no replay to resume: run demo/scripts/replay.sh first" >&2; exit 1; }
  harness="$(sed -n "s/^  harness: '\(.*\)',$/\1/p" "$config")"
  if grep -q "type: 'local'" "$config"; then local=true; fi
  [ -z "$tracker" ] || { echo "✗ a run resumes on the tracker it started with: drop --tracker" >&2; exit 2; }
  [ -z "$records" ] || { echo "✗ a run resumes on the records store it started with: drop --records" >&2; exit 2; }
  if grep -q "records: { type: 'mongodb'" "$config"; then records=mongodb; fi
  tracker="$(tracker_of_config "$config")"
fi
case "${harness:=claude-code}" in
  claude-code | copilot) ;;
  *) echo "$USAGE" >&2; exit 2 ;;
esac

if [ "$local" = true ] || [ "$records" = mongodb ]; then
  docker info >/dev/null 2>&1 || { echo "✗ Docker is not running" >&2; exit 1; }
fi
if [ "$local" != true ]; then
  curl -fsS "$CODER_URL/healthz" >/dev/null 2>&1 || { echo "✗ Coder is not running: run demo/scripts/up.sh" >&2; exit 1; }
fi

# The app runs the factory as a project does (ADR-0035): installed in its .factory/ from the package.
bernard="$work/.factory/node_modules/.bin/bernard"
# Warning: on Coder, the replay drives the run in the foreground, in this terminal: the feature's workspace installs no
# bernard in its .factory/ and holds no Claude Code token, and its telemetry would stay in the workspace.
foreground=()
[ "$local" = true ] || foreground=(--foreground)
if [ "$command" = run ] && [ "$local" = true ]; then
  echo "==> starting a fresh Postgres for the worktrees' databases"
  docker rm -f "$LOCAL_PG" >/dev/null 2>&1 || true
elif [ "$command" = run ]; then
  echo "==> deleting the previous run's workspaces"
  for ws in $(coder list --output json | jq -r --arg t "$CODER_TEMPLATE" '.[] | select(.template_name == $t) | .name'); do
    coder delete "$ws" --yes >/dev/null
  done
fi
if [ "$local" = true ] && [ -z "$(docker ps -q --filter "name=^$LOCAL_PG$")" ]; then
  # Postgres keeps its data in memory: on a resumed run, each worktree's setup makes its database again.
  mkdir -p "$STATE_DIR"
  [ -s "$LOCAL_PG_PASSWORD_FILE" ] || (umask 077 && openssl rand -hex 16 > "$LOCAL_PG_PASSWORD_FILE")
  docker run -d --rm --name "$LOCAL_PG" -e POSTGRES_USER=app -e POSTGRES_PASSWORD="$(cat "$LOCAL_PG_PASSWORD_FILE")" \
    -p "127.0.0.1:$LOCAL_PG_PORT:5432" --tmpfs /var/lib/postgresql/data postgres:17-alpine >/dev/null
  for _ in $(seq 1 60); do docker exec "$LOCAL_PG" pg_isready -q -h 127.0.0.1 -U app && break; sleep 1; done
  docker exec "$LOCAL_PG" pg_isready -q -h 127.0.0.1 -U app
fi

if [ "$records" = mongodb ]; then
  # A resumed run reads the records the stopped replay left in the container, which `--rm` removes only when it stops.
  [ "$command" = resume ] || docker rm -f "$MONGO" >/dev/null 2>&1 || true
  if [ "$command" = resume ] && [ -z "$(docker ps -q --filter "name=^$MONGO$")" ]; then
    echo "✗ the records' MongoDB $MONGO is gone, and its records with it: replay without --resume" >&2
    exit 1
  fi
  if [ -z "$(docker ps -q --filter "name=^$MONGO$")" ]; then
    echo "==> starting MongoDB as a single-node replica set for the records"
    docker run -d --rm --name "$MONGO" -p "127.0.0.1:$MONGO_PORT:27017" mongo:8 --replSet rs0 --bind_ip_all >/dev/null
    for _ in $(seq 1 60); do docker exec "$MONGO" mongosh --quiet --eval 'db.runCommand({ ping: 1 }).ok' >/dev/null 2>&1 && break; sleep 1; done
    docker exec "$MONGO" mongosh --quiet --eval 'rs.initiate()' >/dev/null
    for _ in $(seq 1 60); do [ "$(docker exec "$MONGO" mongosh --quiet --eval 'db.hello().isWritablePrimary')" = true ] && break; sleep 1; done
    [ "$(docker exec "$MONGO" mongosh --quiet --eval 'db.hello().isWritablePrimary')" = true ]
  fi
  export BERNARD_RECORDS_MONGODB_URI="$MONGO_URI"
fi

case "$tracker" in
  jira)
    # The feature starts from its Jira issue, and is named after its key in lowercase.
    FEATURE=EXP-1
    feature_id=exp-1
    ;;
  github)
    # The feature starts from its GitHub issue, and is named issue-<number>.
    [ "$harness" != copilot ] || [ -s "$COPILOT_TOKEN_FILE" ] || { echo "✗ the GitHub stub's GH_TOKEN would stand for the Copilot sessions' token: put one in $COPILOT_TOKEN_FILE" >&2; exit 1; }
    FEATURE=1
    feature_id=issue-1
    ;;
  asana)
    # The feature starts from its Asana task, and is named task-<gid>.
    FEATURE=1200000000000101
    feature_id=task-1200000000000101
    ;;
  *)
    feature_id=$FEATURE
    ;;
esac
export_tracker_env "$tracker"
if [ -n "$tracker" ]; then
  # A fresh replay starts from fresh issues; a resumed one finds them as the stopped run left them.
  if [ "$command" = run ]; then
    stop_tracker_stub "$tracker" || { echo "✗ the $tracker stub already serves, not started by the demo: stop it first" >&2; exit 1; }
    rm -rf "${STATE_DIR:?}/$tracker"
  fi
  start_tracker_stub "$tracker"
fi

if [ "$command" = run ]; then
  echo "==> resetting the app's repository, with the factory installed from its package"
  rm -rf "$work" "$GIT_DIR/app.git"
  rsync -a --exclude node_modules --exclude tmp --exclude .env "$DEMO_DIR/app/" "$work/"
  if [ "$harness" = copilot ]; then
    # The app as a GitHub Copilot project: the harness in its config, and its instructions in AGENTS.md.
    sed -i.bak "s/^  harness: 'claude-code',$/  harness: 'copilot',/" "$config" && rm "$config.bak"
    mv "$work/CLAUDE.md" "$work/AGENTS.md"
  fi
  if [ -n "$gates" ]; then
    # A human reviews each `api` ticket before its pull request is made ready: the gate waits on `bernard resume --approve`.
    sed -i.bak "s/policy: 'decide-and-log'/policy: 'block'/" "$pipelines" && rm "$pipelines.bak"
  fi
  if [ "$local" = true ]; then
    # The app's runner becomes the local one: each new worktree gets a copy of the checkout's `.env`, which git
    # ignores, then the demo's script gives it a database of its own.
    RUNNER="runner: { type: 'local', worktree: { copy: ['.env'], setup: 'bash \"$DEMO_DIR/scripts/local-setup.sh\"' } }," \
      perl -pi -e 's/runner: \{ type: .coder.*/$ENV{RUNNER}/' "$config"
    grep -q "type: 'local'" "$config"
    # The developer's own `.env`, on the database Postgres makes for its user.
    (umask 077 && echo "DATABASE_URL=postgres://app:$(cat "$LOCAL_PG_PASSWORD_FILE")@localhost:$LOCAL_PG_PORT/app" > "$work/.env")
  fi
  if [ "$records" = mongodb ]; then
    # The app's records go to the MongoDB container, its URI coming from the environment, never from the overlay.
    RECORDS="records: { type: 'mongodb', database: '$MONGO_DATABASE' }," \
      perl -pi -e 's/^(\s*)(telemetry: \{ type: .jsonl.*)$/$1$2\n$1$ENV{RECORDS}/' "$config"
    grep -q "records: { type: 'mongodb'" "$config"
  fi
  if [ "$tracker" = github ]; then
    # The app's tracker is GitHub, its feature folder named after the issue, and its plan names no ticket's issue: the
    # run creates them, as tasks.
    TRACKER="tracker: { type: 'github', create: { issueType: 'Task' }, statuses: { started: { Status: 'Dev team', 'Team progress': 'In progress' }, inReview: { Status: 'Dev team', 'Team progress': 'In review' }, blocked: { Status: 'Todo', 'Team progress': 'Not started' }, done: { Status: 'Done', 'Team progress': 'Done' } } }," \
      perl -pi -e 's/^(\s*)(telemetry: \{ type: .jsonl.*)$/$1$2\n$1$ENV{TRACKER}/' "$config"
    grep -q "tracker: { type: 'github'" "$config"
    mv "$work/docs/features/expense-reports" "$work/docs/features/$feature_id"
  fi
  if [ "$tracker" = jira ]; then
    # The app's tracker is Jira, its feature folder named after the issue, and its plan names no ticket's issue: the run
    # creates them, as tasks.
    TRACKER="tracker: { type: 'jira', create: { issueType: 'Task' }, statuses: { started: 'In Progress', inReview: 'In Review', blocked: 'Blocked', done: 'Done' } }," \
      perl -pi -e 's/^(\s*)(telemetry: \{ type: .jsonl.*)$/$1$2\n$1$ENV{TRACKER}/' "$config"
    grep -q "type: 'jira'" "$config"
    mv "$work/docs/features/expense-reports" "$work/docs/features/$feature_id"
  fi
  if [ "$tracker" = asana ]; then
    # The app's tracker is Asana, its feature folder named after the task, and its plan names no ticket's task: the run
    # creates them, tagged `bernard`.
    TRACKER="tracker: { type: 'asana', create: { tags: ['1200000000000031'] }, statuses: { started: { section: 'In progress', fields: { Stage: 'In progress' } }, inReview: { section: 'Review', fields: { Stage: 'Waiting for PO' } }, blocked: { section: 'To do', fields: { Stage: 'Not started' } }, done: { section: 'Done', fields: { Stage: 'Done' }, completed: true } } }," \
      perl -pi -e 's/^(\s*)(telemetry: \{ type: .jsonl.*)$/$1$2\n$1$ENV{TRACKER}/' "$config"
    grep -q "tracker: { type: 'asana'" "$config"
    mv "$work/docs/features/expense-reports" "$work/docs/features/$feature_id"
  fi
  # This checkout's version may not be on npm: the app pins the tarball of this checkout instead, next to its config.
  mkdir -p "$work/.factory"
  pnpm --dir "$REPO_DIR" pack --pack-destination "$work/.factory" >/dev/null
  # Warning: pnpm prints its errors on stdout: a failed install shows its output, or the replay stops without a word.
  if ! install=$(cd "$work/.factory" && pnpm --ignore-workspace add -E ./theodo-bernard-*.tgz 2>&1); then
    echo "$install" >&2
    exit 1
  fi
  "$bernard" sync --cwd "$work" >/dev/null
  git -C "$work" init -q -b main
  git -C "$work" add -A
  git -C "$work" -c user.name="Demo" -c user.email="demo@factory-demo.local" \
    commit -qm "chore: the app before the expense reports feature"
  git clone -q --bare "$work" "$GIT_DIR/app.git"
  # The bugfix pipeline's base branch (`baseBranch` in the app's pipelines): its feature branch starts from it.
  git -C "$GIT_DIR/app.git" branch develop main
  git -C "$work" remote add origin "$GIT_DIR/app.git"
  if [ "$tracker" = jira ]; then
    echo "==> the startup errors: bernard run refuses a missing JIRA_* variable, then a status no transition reaches"
    (unset JIRA_PROJECT && "$bernard" run "$FEATURE" -C "$work" ${foreground[@]+"${foreground[@]}"}) || true
    cp "$config" "$config.bak"
    perl -pi -e "s/done: 'Done'/done: 'Archived'/" "$config"
    "$bernard" run "$FEATURE" -C "$work" ${foreground[@]+"${foreground[@]}"} || true
    mv "$config.bak" "$config"
  fi
  if [ "$tracker" = github ]; then
    echo "==> the startup errors: bernard run refuses a missing GITHUB_TRACKER_* variable, then an option the board lacks"
    (unset GITHUB_TRACKER_PROJECT && "$bernard" run "$FEATURE" -C "$work" ${foreground[@]+"${foreground[@]}"}) || true
    cp "$config" "$config.bak"
    perl -pi -e "s/'Team progress': 'Done'/'Team progress': 'Archived'/" "$config"
    "$bernard" run "$FEATURE" -C "$work" ${foreground[@]+"${foreground[@]}"} || true
    mv "$config.bak" "$config"
  fi
  if [ "$tracker" = asana ]; then
    echo "==> the startup errors: bernard run refuses a missing ASANA_PROJECT, then a section the project lacks"
    (unset ASANA_PROJECT && "$bernard" run "$FEATURE" -C "$work" ${foreground[@]+"${foreground[@]}"}) || true
    cp "$config" "$config.bak"
    perl -pi -e "s/section: 'Done'/section: 'Archived'/" "$config"
    "$bernard" run "$FEATURE" -C "$work" ${foreground[@]+"${foreground[@]}"} || true
    mv "$config.bak" "$config"
  fi
else
  [ -x "$bernard" ] || { echo "✗ no replay to resume: run demo/scripts/replay.sh first" >&2; exit 1; }
fi

plan_ws="$feature_id-plan"
plan_build() {
  coder list --output json | jq -r --arg w "$plan_ws" '.[] | select(.name == $w) | "\(.latest_build.status) \(.latest_build.build_number)"'
}
plan_before=
plan_before_build=
if [ "$local" != true ] && [ "$command" = resume ]; then
  plan_listed="$(plan_build)"
  read -r plan_before plan_before_build <<<"$plan_listed" || true
  echo "==> before the resume, the feature's workspace $plan_ws is ${plan_before:-gone}"
fi

echo "==> $([ "$command" = run ] && echo running || echo resuming) $FEATURE on $harness with bernard $("$bernard" --version), report in $DEMO_DIR/runs/"
# Without a token, bernard starts the harness's login flow (`claude setup-token` or `gh auth login`).
if [ "$harness" = copilot ] && [ -s "$COPILOT_TOKEN_FILE" ]; then
  export "COPILOT_GITHUB_TOKEN=$(cat "$COPILOT_TOKEN_FILE")"
fi
# The run's spans go to an OpenTelemetry backend (ADR-0048): the caller's, or the demo's Jaeger when it names none.
jaeger=false
if [ -z "${OTEL_EXPORTER_OTLP_ENDPOINT:-}" ] && [ -z "${OTEL_EXPORTER_OTLP_TRACES_ENDPOINT:-}" ]; then
  "$DEMO_DIR/scripts/jaeger.sh"
  export OTEL_EXPORTER_OTLP_ENDPOINT="http://127.0.0.1:$JAEGER_OTLP_PORT"
  jaeger=true
fi
# A sleeping Mac freezes the workspaces mid-session: keep it awake while the run lasts.
keep_awake=()
command -v caffeinate >/dev/null && keep_awake=(caffeinate -dims)
set +e
started=true
if [ ${#foreground[@]} -eq 0 ]; then
  "$bernard" "$command" "$FEATURE" -C "$work" \
    --upstream-done ${handoffs[@]+"${handoffs[@]}"} ${FACTORY_MODEL:+--model "$FACTORY_MODEL"} \
    ${answer[@]+"${answer[@]}"} ${pipeline[@]+"${pipeline[@]}"}
  status=$?
  [ "$status" -eq 0 ] || started=false
  if [ "$status" -eq 0 ]; then
    echo "==> bernard returned at once: the run goes on in its run session, bernard status marks it running"
    "$bernard" status --cwd "$work" | cat
    echo "==> bernard attach follows it until it ends; Ctrl+C would leave attach only, the run going on"
    "${keep_awake[@]}" "$bernard" attach "$feature_id" -C "$work"
    status=$?
  fi
else
  "${keep_awake[@]}" "$bernard" "$command" "$FEATURE" -C "$work" "${foreground[@]}" \
    --upstream-done ${handoffs[@]+"${handoffs[@]}"} ${FACTORY_MODEL:+--model "$FACTORY_MODEL"} \
    ${answer[@]+"${answer[@]}"} ${pipeline[@]+"${pipeline[@]}"}
  status=$?
fi
set -e
run_status=$status
if [ "$local" != true ] && [ "$run_status" -eq 0 ]; then
  echo "==> the feature is delivered: its workspace $plan_ws is deleted once the run has exited"
elif [ "$local" != true ] && [ "$started" = true ]; then
  # The feature's own workspace stops 65 s after the run has exited (ADR-0082).
  plan_after=
  plan_listed=unknown
  for _ in $(seq 1 48); do
    if ! plan_listed="$(plan_build)"; then
      echo "FAIL: coder list failed: the state of $plan_ws after a run that ended undone is unknown" >&2
      status=1
      plan_listed=unknown
      break
    fi
    read -r plan_after plan_after_build <<<"$plan_listed" || true
    case "$plan_after" in stopped | '') break ;; esac
    sleep 5
  done
  if [ -z "$plan_listed" ]; then
    echo "FAIL: $plan_ws is deleted after a run that ended undone: it should be stopped" >&2
    status=1
  elif [ -n "$plan_after" ]; then
    echo "==> the run ended undone: the feature's workspace $plan_ws is $plan_after, its disk and branch kept (build #$plan_after_build)"
    if [ "$plan_after" != stopped ]; then
      echo "FAIL: $plan_ws is still $plan_after 4 min after a run that ended undone: it should be stopped" >&2
      status=1
    fi
  fi
  # A start, then the stop at the end of the resumed run: two builds at least.
  if [ "$plan_before" = stopped ] && [ "$plan_after" = stopped ]; then
    if [ "$plan_after_build" -lt $((plan_before_build + 2)) ]; then
      echo "FAIL: $plan_ws went from build #$plan_before_build to #$plan_after_build: the resume did not start it" >&2
      status=1
    else
      echo "==> the resume started $plan_ws again, from build #$plan_before_build, and the run stopped it at its end"
    fi
  fi
fi
echo "==> bernard status, from the records on the app's remote"
# Piped, so it prints the list instead of opening the picker.
"$bernard" status --cwd "$work" | cat
"$bernard" status "$feature_id" -C "$work"
# The run just written: its folder is named after the time it started.
out="$(find "$DEMO_DIR/runs" -mindepth 2 -maxdepth 2 -name events.jsonl -exec dirname {} \; | sort | tail -1)"
[ -n "$out" ] && node "$DEMO_DIR/scripts/report.mjs" "$out" "$GIT_DIR/app.git"
# The bugfix pipeline's graphs have no parallel step.
if [ -n "$out" ] && [ "$command" = run ] && [ "$status" -eq 0 ] && [ "${pipeline[1]:-}" != bugfix ]; then
  echo "==> the lanes of the parallel step, in the trace: both start before either ends"
  node "$DEMO_DIR/scripts/lanes.mjs" "$out" || status=1
fi
if [ -n "$out" ] && [ "$command" = run ] && [ "$run_status" -eq 0 ] && [ "${pipeline[1]:-}" != bugfix ]; then
  echo "==> the endings, in the trace: merge, ready-for-review and report for the tickets, ready-for-review for the feature's downstream"
  node "$DEMO_DIR/scripts/endings.mjs" "$out" || status=1
fi
if [ -n "$out" ] && [ "$command" = run ] && [ "${pipeline[1]:-}" = bugfix ]; then
  echo "==> the tickets handoff each ticket's first step read from its ticketsHandoffDir: the app's sharedRisk"
  node "$DEMO_DIR/scripts/tickets-handoff.mjs" "$out" || status=1
fi
if [ -n "$out" ] && [ "$command" = run ] && [ "$run_status" -eq 0 ]; then
  echo "==> the models of the agent steps, on their result lines and in the digest: each step's model, even with no tier"
  node "$DEMO_DIR/scripts/models.mjs" "$out" "$GIT_DIR/app.git" "$work" || status=1
fi
if [ -n "$out" ]; then
  echo "==> the attempt logs' line times: every log line is stamped, the raw output is not"
  node "$DEMO_DIR/scripts/log-times.mjs" "$out" || status=1
fi
if [ "$tracker" = jira ]; then
  echo "==> the Jira stub's issues, their parent and their moves, then the links between them"
  curl -fsS "$JIRA_BASE_URL/__issues" | jq -r '
    (.issues[] | "\(.key)  \(.summary)  [\(.status)]\(if .parent then "  under \(.parent)" else "" end)\(if (.moves | length) > 0 then "\n    " + ([.moves[] | "\(.from) → \(.to)"] | join("\n    ")) else "" end)"),
    (.links[] | "\(.from) \(.type | ascii_downcase) \(.to)")'
fi
if [ "$tracker" = github ]; then
  echo "==> the GitHub stub's board items and the history of their moves"
  curl -fsS "$GITHUB_API_URL/__issues" | jq -r '
    .items[] | "#\(.issue)  \(.fields | to_entries | map("\(.key): \(.value)") | join(", "))" +
      (if (.moves | length) > 0 then "\n    " + ([.moves[] | "\(.field): \(.from) → \(.to)"] | join("\n    ")) else "" end)'
fi
if [ "$tracker" = asana ]; then
  echo "==> the Asana stub's tasks, their section, fields and moves, then their dependencies"
  curl -fsS "$ASANA_API_URL/__tasks" | jq -r '
    (.tasks[] | "\(.gid)  \(.name)  [\(.section // "no section")\(.fields | to_entries | map(", \(.key): \(.value)") | join(""))\(if .completed then ", completed" else "" end)]\(if .parent then "  under \(.parent)" else "" end)" +
      (if (.moves | length) > 0 then "\n    " + ([.moves[] | "\(.field): \(.from) → \(.to)"] | join("\n    ")) else "" end)),
    (.dependencies[] | "\(.blocked) depends on \(.blocker)")'
fi
if [ "$jaeger" = true ]; then
  echo "==> the run's spans, one trace of this run: http://localhost:$JAEGER_UI_PORT/search?service=bernard"
else
  echo "==> the run's spans went to ${OTEL_EXPORTER_OTLP_TRACES_ENDPOINT:-${OTEL_EXPORTER_OTLP_ENDPOINT:-}}"
fi
if [ "$records" = mongodb ]; then
  echo "==> the records are in MongoDB, and the feature's and the tickets' branches show code only"
  "$DEMO_DIR/scripts/check-records.sh" "$GIT_DIR/app.git" --mongodb "$MONGO" "$MONGO_DATABASE" || [ "$status" -ne 0 ] || status=1
else
  echo "==> the records are on bernard/records, and the feature's and the tickets' branches show code only"
  "$DEMO_DIR/scripts/check-records.sh" "$GIT_DIR/app.git" || [ "$status" -ne 0 ] || status=1
fi
echo "==> the tickets ran on the names the app's overlay configures, none on the default ticket/ names"
if [ -n "$(git --git-dir "$GIT_DIR/app.git" for-each-ref --format='%(refname)' refs/heads/ticket/)" ]; then
  echo "FAIL: a ticket/* branch is on the remote: the replay ignored \`branches\`" >&2
  status=1
fi
echo "==> a step a stopped run left: bernard status and the viewer both read it left"
"$DEMO_DIR/scripts/left.sh" || [ "$status" -ne 0 ] || status=1
exit "$status"
