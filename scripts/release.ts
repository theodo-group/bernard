// Prepares a release: picks the next version, writes it to package.json, adds its section to CHANGELOG.md and runs sync:all (CONTRIBUTING.md, Release).
// Usage: pnpm release
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { addSection } from './changelog.ts'
import { ask, choose, done, fail } from './prompts.ts'

const NO_BUMP = 'No version bumped.'
const CUSTOM = 'custom'

const manifest = readFileSync('package.json', 'utf8')
const current = /"version": "([^"]+)"/.exec(manifest)?.[1] ?? ''
const parsed = parse(current) ?? fail(`package.json has a version release.ts cannot bump: ${current}`)

const next = await pickVersion(current, parsed)
writeFileSync('package.json', manifest.replace(`"version": "${current}"`, `"version": "${next}"`))
addSection(next)
execFileSync('pnpm', ['sync:all'], { stdio: 'inherit' })

done(
  `package.json is at ${next}. Fill its section of CHANGELOG.md from what was merged: git log --first-parent --format='%s%n%b' v${current}..HEAD. Then commit, open a pull request, and merge it: the Release workflow tags v${next} and publishes it.`,
)

async function pickVersion(current: string, parsed: Version): Promise<string> {
  const choice = await choose(`Current version is ${current}. Next version?`, {
    choices: [
      ...candidates(parsed).map(({ label, version }) => ({ value: version, label: version, hint: label })),
      { value: CUSTOM, label: 'Other…' },
    ],
    onCancel: NO_BUMP,
  })
  if (choice !== CUSTOM) {
    return choice
  }
  return ask('Version, such as 1.2.0 or 1.2.0-beta.0', {
    validate: (value) => (parse(value) ? undefined : 'Not a version X.Y.Z or X.Y.Z-tag.N'),
    onCancel: NO_BUMP,
  })
}

type Version = { major: number; minor: number; patch: number; pre: { tag: string; number: number } | undefined }

function parse(version: string): Version | undefined {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([a-z]+)\.(\d+))?$/.exec(version)
  if (!match) {
    return undefined
  }
  const [, major, minor, patch, tag, number] = match
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    pre: tag ? { tag, number: Number(number) } : undefined,
  }
}

function candidates({ major, minor, patch, pre }: Version): { label: string; version: string }[] {
  const base = `${major}.${minor}.${patch}`
  if (pre) {
    return [
      { label: `next ${pre.tag}`, version: `${base}-${pre.tag}.${pre.number + 1}` },
      { label: `stable ${base}`, version: base },
      { label: 'minor', version: `${major}.${minor + 1}.0` },
      { label: 'major', version: `${major + 1}.0.0` },
    ]
  }
  return [
    { label: 'patch', version: `${major}.${minor}.${patch + 1}` },
    { label: 'minor', version: `${major}.${minor + 1}.0` },
    { label: 'major', version: `${major + 1}.0.0` },
    { label: 'pre-release of the next patch', version: `${major}.${minor}.${patch + 1}-alpha.0` },
  ]
}
