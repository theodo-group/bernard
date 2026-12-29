#!/usr/bin/env bash
# Shows optimising from the records (IDR optimise): draws the `optimise` pipeline the core ships, whose upstream steps,
# `scope` and `tickets`, are commands, then builds a throwaway git repository holding this repository's own feature
# plans on its `main` and their records on `bernard/records`, prints the digest of the features that ended
# `bernard optimise digest` would hand the `optimise` step, its review causes split by finding, and checks that an
# `optimise.json` in a feature's folder removes the feature from the next digest. It then follows up a cause that
# `optimise.json` records `unproven`: `resolved` once a later feature ran 3 attempts of its step, `recurred` once one
# fails by it. Needs neither Coder nor a token. `replay.sh` followed by
# `bernard run --pipeline optimise` in the app runs the whole segment for real, on the feature it names `optimise-<date>`.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../env.sh"
cd "$REPO_DIR"

bernard=(node "$REPO_DIR/packages/cli/src/bin.ts")
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

check() {
  jq -e "${@:3}" "$2" "$1" > /dev/null
}

echo "==> the core ships the optimise pipeline: its upstream steps, the scope and tickets commands, and its segment"
"${bernard[@]}" pipeline --cwd demo/app --pipeline optimise | grep -E '^## `|^A feature goes through|^#### `|^\| `optimise--'

echo "==> a throwaway repository whose main holds the plans of the merged features, and bernard/records their records"
project="$work/project"
records="$work/records"
mkdir -p "$project/.factory" "$records"
cat > "$project/.factory/factory.config.ts" <<'CONFIG'
export default {
  harness: 'claude-code',
  project: { name: 'Optimise demo' },
  adapters: { forge: { type: 'github' }, runner: { type: 'coder', template: 'any', repo: 'any' } },
}
CONFIG
git archive HEAD docs/features | tar -x -C "$project"
rm -f "$project"/docs/features/*/optimise.json
git rev-parse -q --verify origin/bernard/records > /dev/null ||
  git fetch -q origin bernard/records:refs/remotes/origin/bernard/records
git archive origin/bernard/records docs/features | tar -x -C "$records"
echo "==> stamping the result lines of the implement and validate steps with usage, model and effort, as a run records them"
node "$REPO_DIR/demo/scripts/maintain/stamp-usage.mjs" "$records"
git init -q --bare "$work/origin.git"
for repo in "$project" "$records"; do
  git -C "$repo" init -q -b main
  git -C "$repo" config user.name Bernard
  git -C "$repo" config user.email bernard@example.com
  git -C "$repo" remote add origin "$work/origin.git"
done
git -C "$records" checkout -q -b bernard/records
commit() {
  git -C "$1" add -A
  git -C "$1" commit -q -m "$2"
  git -C "$1" push -q origin "$(git -C "$1" branch --show-current)"
}
commit "$project" "plans"
commit "$records" "records"

echo "==> bernard optimise digest: the causes across features, failure classes, review findings, crashes, exhausted steps and feedback, ranked, dated and sampled"
"${bernard[@]}" optimise digest -C "$project" > "$work/digest-before.json"
jq -r '"\(.features | length) features to analyse, \(.causes | length) causes, the most repeated first, in \(tostring | length) characters:"' "$work/digest-before.json"
jq -r '.causes[:5][] | "  \(.count)x \(.key), last on \(.lastAt // "?"): features \(.features | join(", "))"' "$work/digest-before.json"
echo "==> the review causes: each failed review attempt shared among the reviewer, category and rule of its blocking and major findings"
jq -r '[.causes[] | select(.kind == "review")][:5][] | "  \(.count) of \(.attempts) attempts, \(.findings) findings: \(.reviewer) · \(.category)\(if .rule then " · \(.rule)" else "" end)"' "$work/digest-before.json"
read -r -a digested <<< "$(jq -r '.features | join(" ")' "$work/digest-before.json")"
review_attempts="$(node "$REPO_DIR/demo/scripts/maintain/review-attempts.mjs" "$records" "${digested[@]}")"
jq -r --arg attempts "$review_attempts" '"  the \([.causes[] | select(.kind == "review")] | length) review causes listed share \([.causes[] | select(.kind == "review") | .count] | add // 0 | . * 100 | round / 100) of the \($attempts) failed review attempts: the bound of 20 causes cuts the others"' "$work/digest-before.json"
echo "==> the latest sample of evidence of the top cause, as the skill reads it: an excerpt, and the record to read when it leaves the root cause open"
jq -r '.causes[0].samples[0] // empty | "  feature \(.feature), ticket \(.ticket // "-"), attempt \(.attempt // "-"), in \(.record):\n    \(.excerpt)"' "$work/digest-before.json"
echo "==> the sample of the top review cause: one finding, its index in the findings of the handoff, cut short, and its fix"
jq -r '[.causes[] | select(.kind == "review")][0].samples[0] // empty | "  feature \(.feature), ticket \(.ticket // "-"), attempt \(.attempt), findings[\(.finding)] of \(.record):\n    \(.excerpt)\n    fix: \(.fix)"' "$work/digest-before.json"
echo "==> the usage profile of the steps, the slowest in total first, the second ranking of the skill"
jq -r '.steps[:4][] | "  \(.step): \(.attempts) attempts, \(.firstPassRate * 100 | round)% first pass, median \((.medianMs // 0) / 1000)s, total \(.totalMs / 1000)s, \(.inputTokens // "-") in / \(.outputTokens // "-") out tokens, models \(.models | join(",")), efforts \(.efforts | join(",")), \(.withoutUsage) without usage"' "$work/digest-before.json"
echo "==> the shape of a suggestion of the usage lens for the slowest step that passes first time: a cheaper model or a lower effort"
jq '.steps | map(select(.totalMs > 0)) | first | {
  lens: "usage", key: "usage:\(.step)", id: "\(.step)-usage", rank: "major", action: "changed",
  cost: "\(.totalMs / 60000 | round) minutes over \(.attempts) attempts",
  change: "set effort: medium on the \(.step) step in .factory/pipelines.ts",
  files: [".factory/pipelines.ts"],
  tradeoff: "a lower effort may lower the quality of the \(.step) step",
  expectedGain: "the median duration of \(.step) drops",
  watch: "medianMs of \(.step) in the next digest, and its firstPassRate staying as it is"
}' "$work/digest-before.json"
[ "$(jq '[.steps[] | select(.totalMs > 0)] | length' "$work/digest-before.json")" -gt 0 ] || { echo "✗ the digest profiles no step with usage" >&2; exit 1; }
check "$work/digest-before.json" '[.causes[] | select(.kind == "review")] | length > 0' || { echo "✗ the digest holds no review cause" >&2; exit 1; }
features="$(jq -r '.features | length' "$work/digest-before.json")"
[ "$features" -gt 0 ] || { echo "✗ the digest lists no feature" >&2; exit 1; }
analysed="$(jq -r '.features[0]' "$work/digest-before.json")"

key="failure:validate:acceptance-gap"
since="$(jq -rn '[inputs.at // empty] | max' "$records"/docs/features/*/.pipeline/*/log.jsonl)"
analysed_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "==> an optimise.json in docs/features/$analysed/, merged on main, removes it from the next digest; it records $key unproven since $since"
jq -n --arg key "$key" --arg since "$since" --arg at "$analysed_at" --arg commit "$(git -C "$project" rev-parse HEAD)" '{
  analysedAt: $at,
  causes: [{
    lens: "failures", key: $key, id: "validate-acceptance-gap",
    summary: "the implement step leaves an acceptance criterion without the test that proves it",
    rank: "major", action: "unproven", cost: "the failed validate attempts of the records",
    change: "a later change may have removed it: \($commit)", commit: $commit, since: $since,
    tradeoff: "none: the change is merged", expectedGain: "no validate attempt fails by acceptance-gap",
    watch: "the follow-up of \($key) resolved"
  }]
}' > "$project/docs/features/$analysed/optimise.json"
commit "$project" "optimise $analysed"
"${bernard[@]}" optimise digest -C "$project" > "$work/digest-after.json"
if check "$work/digest-after.json" '.features | index($f)' --arg f "$analysed"; then
  echo "✗ feature $analysed is still in the digest" >&2
  exit 1
fi
remaining="$(jq -r '.features | length' "$work/digest-after.json")"
[ "$remaining" -eq $((features - 1)) ] || { echo "✗ the digest lists $remaining features, expected $((features - 1))" >&2; exit 1; }
echo "✓ feature $analysed is no longer in the digest, the other $remaining remain"
follow_up() {
  jq -r --arg key "$key" '.followUps[] | select(.key == $key) | "  \(.key) \(.action) since \(.date): \(.verdict), \(.attempts) attempts and \(.occurrences) occurrences since, \(.runsSince) optimise runs since"' "$1"
}
follow_up "$work/digest-after.json"
check "$work/digest-after.json" '.followUps == [.followUps[] | select(.key == $key and .verdict == "pending" and .attempts == 0)] and (.followUps | length == 1)' --arg key "$key" ||
  { echo "✗ the digest does not follow up $key pending" >&2; exit 1; }
echo "✓ $key is followed up, pending: no feature ran after $since"

echo "==> the run analysed every feature: an optimise.json in each of the others, and the next digest has none left"
for feature in "${digested[@]}"; do
  [ "$feature" = "$analysed" ] && continue
  mkdir -p "$project/docs/features/$feature"
  jq -n --arg at "$analysed_at" '{ analysedAt: $at, causes: [] }' > "$project/docs/features/$feature/optimise.json"
done
commit "$project" "optimise the others"
"${bernard[@]}" optimise digest -C "$project" > "$work/digest-analysed.json"
check "$work/digest-analysed.json" '.features == [] and .causes == []' || { echo "✗ the digest still lists features or causes" >&2; exit 1; }
echo "✓ no feature left to analyse"

later() {
  node "$REPO_DIR/demo/scripts/maintain/later-feature.mjs" --records "$records" --to later --since "$since" \
    --step validate --failure-class acceptance-gap "$@" "${digested[@]}"
}
read -r from attempts <<< "$(later)"
echo "==> a later feature, records of feature $from moved after $since: $attempts validate attempts, none failed by acceptance-gap"
commit "$records" "later"
"${bernard[@]}" optimise digest -C "$project" > "$work/digest-resolved.json"
follow_up "$work/digest-resolved.json"
check "$work/digest-resolved.json" '.followUps[] | select(.key == $key) | .verdict == "resolved" and .attempts == $n and .occurrences == 0' --arg key "$key" --argjson n "$attempts" ||
  { echo "✗ the digest does not report $key resolved" >&2; exit 1; }
check "$work/digest-resolved.json" 'all(.causes[]; .key != $key)' --arg key "$key" || { echo "✗ $key is among the causes" >&2; exit 1; }
echo "✓ $key is resolved, and not among the causes"
echo "==> its review causes share its failed review attempts, and no cause is cut"
jq -r '.causes[] | select(.kind == "review") | "  \(.count) of \(.attempts) attempts, \(.findings) findings: \(.key)"' "$work/digest-resolved.json"
later_attempts="$(node "$REPO_DIR/demo/scripts/maintain/review-attempts.mjs" "$records" later)"
[ "$later_attempts" -gt 0 ] || { echo "✗ the later feature has no failed review attempt" >&2; exit 1; }
check "$work/digest-resolved.json" '(.causes | length) < 20' || { echo "✗ the digest is cut at 20 causes" >&2; exit 1; }
check "$work/digest-resolved.json" '[.causes[] | select(.kind == "review") | .count] as $c | ($c | add // 0) - $n | fabs <= 0.005 * ($c | length) + 1e-9' --argjson n "$later_attempts" ||
  { echo "✗ the shared costs of the review causes do not add up to the $later_attempts failed review attempts" >&2; exit 1; }
echo "✓ the shared costs of the review causes add up to the $later_attempts failed review attempts of the records"

echo "==> a record line of the later feature fails validate by acceptance-gap"
later --recurs > /dev/null
commit "$records" "later fails by acceptance-gap"
"${bernard[@]}" optimise digest -C "$project" > "$work/digest-recurred.json"
follow_up "$work/digest-recurred.json"
check "$work/digest-recurred.json" '.followUps[] | select(.key == $key) | .verdict == "recurred" and .occurrences == 1' --arg key "$key" ||
  { echo "✗ the digest does not report $key recurred" >&2; exit 1; }
check "$work/digest-recurred.json" 'any(.causes[]; .key == $key and .count == 1)' --arg key "$key" || { echo "✗ $key is not back among the causes" >&2; exit 1; }
echo "✓ $key recurred, and is back among the causes"
