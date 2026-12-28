export const ANALYSIS_COMMIT =
  'The `optimise.json` files of the run are one atomic commit: `chore(optimise): record the analysis of <count> features`.'

export const analysisTemplate = (featuresFolder: string) => `| Rank | Cause | Action | Cost |
| --- | --- | --- | --- |
| <🟥🟥🟥⬜⬜ for a major cause, 🟨 for a minor one> | \`<id>\` | <🔧 changed, 📝 issue, 📝 #<number>, ✅ fixed, ⏳ unproven or ⚪ none> | <cost> |
| — | cut at 80% | — | — |

🟥 major, scaled 1 to 5 · 🟨 minor · 🔧 changed in the overlay · 📝 issue drafted, or an addition to the description of issue #<number> · ✅ fixed · ⏳ unproven · ⚪ no action

#### <🔧 or 📝> \`<id>\`

<The root cause, in at most two sentences.>

> <a finding, quoted> — \`${featuresFolder}/<feature>/.pipeline/<ticket>/code-review-<n>/handoff.json\`, \`findings[<i>]\`
> <a second finding, quoted> — \`<its handoff.json path>\`, \`findings[<i>]\`

\`\`\`diff
<the diff to .factory/, cut to about 15 lines>
\`\`\`

**Trade-off:** <one line>. **Watch:** <one line>.

| Follow-up | Verdict | Since | Attempts | Occurrences |
| --- | --- | --- | --- | --- |
| \`<key>\` | <recurred, resolved, pending or expired> | <date> | <attempts> | <occurrences> |

**Drafted issues:** <each new issue's title and each addition's #<number>, with the \`optimise.json\` files that hold its body or addition>. A human files them.`

export const ANALYSIS_RULES = `The table, its legend, the proposals, the follow-up table and the drafted issues come from the latest handoff of the step that ran the \`optimise\` prompt, in the directory next to your \`handoffDir\`, and of the \`digest\` step next to it; draw no Mermaid chart.

- The table: one row per entry of its handoff's \`causes\` that is a cause of the \`digest\` step's last handoff or a cause of the usage lens, keyed \`usage:<step>\`, in their order, leaving out the followed keys the handoff appends after them (the follow-up table shows those, with no bar and no row above the cut), each cell a few words. A major cause's bar holds 1 to 5 filled squares, its cost's share of the highest cost of its lens, rounded up, then empty ones to 5: the digest's \`count\` of the cause with the same \`key\` for the failures lens, the \`totalMs\` of its step for the usage lens. The row \`| — | cut at 80% | — | — |\` follows the last major cause.
- A proposal per cause that ends \`changed\` or \`issue\`, in the table's order: its \`summary\` in the feature's \`optimise.json\` gives the root cause. Quote up to two findings of its evidence (a review cause holds one, its sample), each cited by its \`handoff.json\` path in the feature's folder and its index in \`findings\`, never by a link to the forge; a cause with no findings quotes the excerpts of two samples, cited by their \`record\`. The diff is the change to \`.factory/\` the cause made; a drafted issue shows its title instead.
- The follow-up table: one row per entry of the \`followUps\` of the \`digest\` step's last handoff; leave it out when there is none.
- Leave out the drafted issues when none is drafted.
- When the description runs over what the forge keeps, leave out the minor rows first, then shorten the proposals.`
