#!/bin/sh
# WARNING: returns no permissionDecision, so the rewritten command still goes through the permission rules.
payload=$(cat)
printf '%s' "$payload" | jq -c '
  .tool_input as $in
  | ($in.command // "") as $cmd
  | ($cmd | gsub("(?<pre>\\bpnpm\\s+(?:run\\s+|exec\\s+)?(?:test(?::int)?|vitest)\\b[^|;&\\n]*?)\\s+--(?=\\s|$)"; "\(.pre)")) as $fixed
  | select($fixed != $cmd)
  | {
      systemMessage: "Dropped `--` from a test command",
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        updatedInput: ($in + {command: $fixed}),
        additionalContext: "Rewrote to `\($fixed)`. `--` makes vitest ignore the files after it and run the whole suite. Filter with `pnpm test:int <path> -t <name>`."
      }
    }
'
