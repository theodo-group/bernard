#!/bin/sh
# Refuses the whole integration suite to a Claude Code session that names no file: it takes minutes, and CI runs it.
command -v jq >/dev/null || exit 0
jq -e '
  [
    (.tool_input.command // "")
    | gsub("<<-?\\s*[\u0027\"]?(?<tag>\\w+)[\u0027\"]?[\\s\\S]*?\\n\\s*\\k<tag>(?=\\n|$)"; "")
    | gsub("\u0027[^\u0027]*\u0027|\"(?:\\\\[\\s\\S]|[^\"\\\\])*\""; "QUOTED")
    | scan("(?:\\A|[;&|(\\n])\\s*(?:\\w+=\\S*\\s+)*pnpm\\s+(?:run\\s+)?test:int(?=\\s|$|[;&|)])((?:[0-9]*>&[0-9]|[^;&|)\\n])*)")[0]
    | gsub("(?:^|\\s)(?:-t|--testNamePattern|--reporter|--shard|--exclude|--bail|--retry|--maxWorkers)\\s+[^\\s-]\\S*"; " ")
    | gsub("(?:^|\\s)[0-9]*[<>]+\\s*\\S+"; " ")
    | gsub("(?:^|\\s)-\\S*"; " ")
    | select(test("\\S") | not)
  ] | length > 0
' >/dev/null || exit 0
echo "Blocked: \`pnpm test:int\` with no file runs the whole integration suite, in minutes, and CI runs it. Name the tests you touched: \`pnpm test:int <path> -t <name>\`. When you do need every one, to debug how they run together, use \`pnpm test:int:all\`." >&2
exit 2
