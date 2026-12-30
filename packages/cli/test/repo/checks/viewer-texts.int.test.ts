import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { describe, expect, it, onTestFinished } from 'vitest'

const REPO = join(import.meta.dirname, '../../../../..')
const CHECK = join(REPO, 'scripts/checks/viewer-texts.ts')
const MOVE = 'is written in the component: write it in the catalogue of each language, and read it with t()'

const en = {
  home: { title: 'Runs', runs_one: '{{count}} run', runs_other: '{{count}} runs', since: 'since {{day}}' },
}
const fr = {
  home: {
    title: 'Runs',
    runs_one: '{{count}} run',
    runs_many: '{{count}} de runs',
    runs_other: '{{count}} runs',
    since: 'depuis {{day}}',
  },
}
const USES = "t('home.title'); t('home.runs', { count }); t('home.since', { day })"

// Warning: TypeScript's API kills its compiler as it closes, which at times makes it write this line on the check's stderr.
const COMPILER_KILLED = 'context canceled'

const outcome = ({ status, stderr }: { status: number | null; stderr: string }) => ({
  status,
  problems: stderr
    .split('\n')
    .filter((line) => line !== '' && line !== COMPILER_KILLED)
    .map((line) => line.replace(/^✗ /, '')),
})

const viewerTextProblems = (catalogues: Record<string, unknown>, sources: Record<string, string>) => {
  const dir = tempFolder('viewer-texts-')
  onTestFinished(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  const write = (path: string, text: string) => {
    const file = join(dir, 'packages/viewer', path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  for (const [language, catalogue] of Object.entries(catalogues)) {
    write(`src/i18n/locales/${language}/home.json`, JSON.stringify(catalogue))
  }
  for (const [path, text] of Object.entries(sources)) {
    write(path, text)
  }
  return outcome(spawnSync('node', [CHECK], { cwd: dir, encoding: 'utf8' }))
}

const failing = (problems: string[]) => ({ status: 1, problems })
const PASSING = { status: 0, problems: [] }

const textsOf = (sources: Record<string, string>) => viewerTextProblems({ en, fr }, { 'src/uses.ts': USES, ...sources })
const component = (path: string, body: string) => textsOf({ [path]: `export const A = () => ${body}\n` })

describe("the viewer's texts check", () => {
  it('passes a catalogue whose languages hold the same keys, plural forms and variables, each quoted by a source', () => {
    expect(textsOf({})).toEqual(PASSING)
  })

  it('passes the repo, and says what it proved', () => {
    const { status, stdout } = spawnSync('node', [CHECK], { cwd: REPO, encoding: 'utf8' })

    expect({ status, stdout }).toEqual({
      status: 0,
      stdout: '✓ the 2 catalogues hold the same keys, src/ quotes each one, and its components write no text\n',
    })
  })

  describe('a key missing from a language', () => {
    it('fails on a key of en absent from fr, naming it', () => {
      const checked = viewerTextProblems(
        { en: { ...en, home: { ...en.home, empty: 'No runs' } }, fr },
        { 'src/uses.ts': `${USES}; t('home.empty')` },
      )

      expect(checked).toEqual(failing(['fr: no `home.empty`, which en holds: translate it']))
    })

    it('fails on a key of fr absent from en, naming it', () => {
      const checked = viewerTextProblems(
        { en, fr: { ...fr, home: { ...fr.home, empty: 'Aucun run' } } },
        { 'src/uses.ts': `${USES}; t('home.empty')` },
      )

      expect(checked).toEqual(failing(['en: no `home.empty`, which fr holds: translate it']))
    })

    it('fails on a plural base lacking a form its language names: many for French', () => {
      const { runs_many: _, ...lacking } = fr.home

      expect(viewerTextProblems({ en, fr: { home: lacking } }, { 'src/uses.ts': USES })).toEqual(
        failing(['fr: `home.runs` has no `home.runs_many`: Intl.PluralRules names one, many, other for fr']),
      )
    })

    it('fails on a plural base written without its plural forms in one language', () => {
      const checked = viewerTextProblems(
        {
          en,
          fr: {
            home: {
              ...fr.home,
              runs_one: undefined,
              runs_many: undefined,
              runs_other: undefined,
              runs: '{{count}} runs',
            },
          },
        },
        { 'src/uses.ts': USES },
      )

      expect(checked).toEqual(
        failing([
          'fr: `home.runs` has no `home.runs_one`, `home.runs_many`, `home.runs_other`: Intl.PluralRules names one, many, other for fr',
        ]),
      )
    })

    it('fails on a straight apostrophe, naming the key', () => {
      const checked = viewerTextProblems(
        { en, fr: { home: { ...fr.home, title: "L'accueil" } } },
        { 'src/uses.ts': USES },
      )

      expect(checked).toEqual(failing(['fr: `home.title` has a straight apostrophe: write ’']))
    })

    it('fails on a variable of en absent from fr, naming the languages that have it', () => {
      const checked = viewerTextProblems(
        { en, fr: { home: { ...fr.home, since: 'depuis hier' } } },
        { 'src/uses.ts': USES },
      )

      expect(checked).toEqual(failing(['fr: `home.since` has no {{day}}, which en has: write it in each language']))
    })

    it('fails on a variable of fr absent from en', () => {
      const checked = viewerTextProblems(
        { en, fr: { home: { ...fr.home, title: 'Runs de {{project}}' } } },
        { 'src/uses.ts': USES },
      )

      expect(checked).toEqual(failing(['en: `home.title` has no {{project}}, which fr has: write it in each language']))
    })

    it('reads a variable with a format as its name', () => {
      const checked = viewerTextProblems(
        { en: { home: { ...en.home, since: 'since {{day, datetime}}' } }, fr },
        { 'src/uses.ts': USES },
      )

      expect(checked).toEqual(PASSING)
    })

    it('passes a plural whose variable only some of its forms write', () => {
      const checked = viewerTextProblems(
        { en: { home: { ...en.home, runs_one: 'one run' } }, fr },
        { 'src/uses.ts': USES },
      )

      expect(checked).toEqual(PASSING)
    })
  })

  describe('a catalogue split into files', () => {
    it('reads the keys of every file of a language', () => {
      const checked = textsOf({
        'src/run/left.ts': "t('run.left')",
        'src/i18n/locales/en/run.json': '{ "run": { "left": "stopped" } }',
        'src/i18n/locales/fr/run.json': '{ "run": { "left": "arrêté" } }',
      })

      expect(checked).toEqual(PASSING)
    })

    it('passes a file of 300 lines and fails on one of 301, naming it', () => {
      const long = (lines: number) => `{${'\n'.repeat(lines - 1)}}\n`

      expect(textsOf({ 'src/i18n/locales/fr/run.json': long(300) })).toEqual(PASSING)
      expect(textsOf({ 'src/i18n/locales/fr/run.json': long(301) })).toEqual(
        failing(['fr/run.json: 301 lines, more than 300: split it by area, in every language']),
      )
    })

    it('fails on an area that two files of a language hold, naming both', () => {
      expect(textsOf({ 'src/i18n/locales/fr/run.json': JSON.stringify(fr) })).toEqual(
        failing(['fr/run.json: `home` is in fr/home.json too: keep an area in one file']),
      )
    })
  })

  describe('a key nothing uses', () => {
    it('fails on a key whose literal no source of src quotes', () => {
      const checked = viewerTextProblems({ en, fr }, { 'src/uses.ts': "t('home.title'); t('home.since', { day })" })

      expect(checked).toEqual(
        failing(['`home.runs`: no source of src/ quotes it: use it, or remove it from every catalogue']),
      )
    })

    it('fails on a key only a test quotes', () => {
      const checked = viewerTextProblems(
        { en, fr },
        { 'src/uses.ts': "t('home.title'); t('home.since', { day })", 'src/uses.test.ts': "t('home.runs')" },
      )

      expect(checked).toEqual(
        failing(['`home.runs`: no source of src/ quotes it: use it, or remove it from every catalogue']),
      )
    })

    it('fails on a key only a source outside src quotes', () => {
      const checked = viewerTextProblems(
        { en, fr },
        { 'src/uses.ts': "t('home.title'); t('home.since', { day })", 'dev/bar.tsx': "t('home.runs')" },
      )

      expect(checked).toEqual(
        failing(['`home.runs`: no source of src/ quotes it: use it, or remove it from every catalogue']),
      )
    })

    it('counts a key quoted in double quotes or backticks, as Trans and a table of keys write it', () => {
      const checked = viewerTextProblems(
        { en, fr },
        {
          'src/a.tsx': '<Trans i18nKey="home.title" />',
          'src/b.ts': 'const KEYS = [`home.runs`, `home.since`] as const',
        },
      )

      expect(checked).toEqual(PASSING)
    })
  })

  describe('a text written straight into a component', () => {
    it('fails on JSX text with a letter, naming the file and the line', () => {
      expect(textsOf({ 'src/routes/index.tsx': 'export const A = () => (\n  <p>Runs</p>\n)\n' })).toEqual(
        failing([`src/routes/index.tsx:2: the JSX text "Runs" ${MOVE}`]),
      )
    })

    it('passes JSX text without a letter', () => {
      expect(component('src/routes/index.tsx', '<p>{count} · 42%</p>')).toEqual(PASSING)
    })

    it('fails on a string literal written as a child of an element or a fragment', () => {
      expect(component('src/routes/index.tsx', "(\n  <p>\n    {'Runs'}\n    <>{'Done'}</>\n  </p>\n)")).toEqual(
        failing([
          `src/routes/index.tsx:3: the JSX text "Runs" ${MOVE}`,
          `src/routes/index.tsx:4: the JSX text "Done" ${MOVE}`,
        ]),
      )
    })

    it.each(['aria-label', 'title', 'placeholder', 'label', 'description', 'alt', 'children'])(
      'fails on a literal in %s',
      (attribute) => {
        expect(component('src/routes/index.tsx', `<Field ${attribute}="Search" />`)).toEqual(
          failing([`src/routes/index.tsx:1: the \`${attribute}\` "Search" ${MOVE}`]),
        )
      },
    )

    it('fails on each literal of a condition in an attribute', () => {
      expect(component('src/routes/index.tsx', "<Field title={open ? 'Close' : 'Open'} />")).toEqual(
        failing([
          `src/routes/index.tsx:1: the \`title\` "Close" ${MOVE}`,
          `src/routes/index.tsx:1: the \`title\` "Open" ${MOVE}`,
        ]),
      )
    })

    it('fails on both sides of ||, ?? and +, and on the right side of && in an attribute', () => {
      expect(
        component(
          'src/routes/index.tsx',
          "<><Field title={name || 'Unnamed'} /><Field alt={(name ?? 'None')} /><Field label={'Step ' + name} /><Field description={open && 'Opened'} /><Field placeholder={'Shown' && open} /></>",
        ),
      ).toEqual(
        failing([
          `src/routes/index.tsx:1: the \`title\` "Unnamed" ${MOVE}`,
          `src/routes/index.tsx:1: the \`alt\` "None" ${MOVE}`,
          `src/routes/index.tsx:1: the \`label\` "Step" ${MOVE}`,
          `src/routes/index.tsx:1: the \`description\` "Opened" ${MOVE}`,
        ]),
      )
    })

    it('fails on a template literal in an attribute', () => {
      expect(component('src/routes/index.tsx', '<Field title={`Step $' + '{name}`} />')).toEqual(
        failing([`src/routes/index.tsx:1: the \`title\` "Step {}" ${MOVE}`]),
      )
    })

    it('passes a compared literal and a call in an attribute', () => {
      expect(
        component('src/routes/index.tsx', "<Field title={state === 'open' ? t('home.title') : label(state)} />"),
      ).toEqual(PASSING)
    })

    it('passes an attribute the rule does not name, and one without a value', () => {
      expect(component('src/routes/index.tsx', '<Field name="Search" data-state="Open" autoFocus label />')).toEqual(
        PASSING,
      )
    })

    it('passes a file name, which is not a text', () => {
      expect(component('src/routes/index.tsx', '<Card aria-label="progress.log">progress.log</Card>')).toEqual(PASSING)
    })

    it.each(['src/run/notify.ts', 'src/components/home/launch.tsx', 'src/format.ts'])(
      'fails on a string with a space between letters in %s',
      (path) => {
        expect(textsOf({ [path]: "export const label = 'in progress'\n" })).toEqual(
          failing([`${path}:1: the string "in progress" ${MOVE}`]),
        )
      },
    )

    it('fails on a template literal with a space between letters in src/run', () => {
      expect(textsOf({ 'src/run/notify.ts': 'export const label = `waits for $' + '{step}`\n' })).toEqual(
        failing([`src/run/notify.ts:1: the string "waits for {}" ${MOVE}`]),
      )
    })

    it.each(['long-running steps', 'mis-à-jour z-10'])(
      'fails on "%s", a text with words a class list could hold',
      (text) => {
        expect(textsOf({ 'src/components/home/launch.tsx': `export const label = '${text}'\n` })).toEqual(
          failing([`src/components/home/launch.tsx:1: the string "${text}" ${MOVE}`]),
        )
      },
    )

    it('fails on a text as the value of a property and as the argument of a constructor other than Error', () => {
      expect(
        textsOf({ 'src/run/notify.ts': "const STATE = { label: 'in progress' }\nnew Notification('Run done')\n" }),
      ).toEqual(
        failing([
          `src/run/notify.ts:1: the string "in progress" ${MOVE}`,
          `src/run/notify.ts:2: the string "Run done" ${MOVE}`,
        ]),
      )
    })

    it('passes a string with a space between letters outside src/run, src/components and format.ts', () => {
      expect(textsOf({ 'src/routes/index.tsx': "export const label = 'in progress'\n" })).toEqual(PASSING)
    })

    it('passes a template whose spaces only surround its expressions', () => {
      expect(textsOf({ 'src/components/bernard/gear.tsx': 'export const d = `M $' + '{x} $' + '{y} Z`\n' })).toEqual(
        PASSING,
      )
    })

    it('passes a text inside t(...) and i18n.t(...)', () => {
      expect(
        component(
          'src/components/home/launch.tsx',
          "<p title={t('home.title', { defaultValue: 'Some runs' })}>{i18n.t('home.title', { fallback: 'Some runs' })}</p>",
        ),
      ).toEqual(PASSING)
    })
  })

  describe('what the check does not look at', () => {
    it('passes the dev bar, outside src', () => {
      expect(textsOf({ 'dev/bar.tsx': "export const Bar = () => <p title='Simulate a run'>Simulate</p>\n" })).toEqual(
        PASSING,
      )
    })

    it.each(['src/components/home/launch.test.tsx', 'src/run/notify.test.ts', 'src/routeTree.gen.ts'])(
      'passes %s',
      (path) => {
        expect(textsOf({ [path]: "export const A = () => <p title='Search runs'>Runs in progress</p>\n" })).toEqual(
          PASSING,
        )
      },
    )

    it('passes a file that is not TypeScript', () => {
      expect(textsOf({ 'src/index.css': '.a { content: "Runs in progress" }\n' })).toEqual(PASSING)
    })

    it('passes class names, in className and in a string of src/components', () => {
      expect(
        textsOf({
          'src/components/card.tsx':
            "const CARD = 'relative rounded-xl border-separator p-4 focus-visible:outline-2'\nexport const A = () => <p className='font-mono text-muted'><span class='flex items-center'>{CARD}</span></p>\n",
        }),
      ).toEqual(PASSING)
    })

    it('passes import and export paths', () => {
      expect(
        textsOf({
          'src/components/card.tsx': "import 'some styles/card sheet.css'\nexport { A } from './the card/a b.tsx'\n",
        }),
      ).toEqual(PASSING)
    })

    it('passes the message of an Error, read by developers', () => {
      expect(textsOf({ 'src/run/context.ts': "throw new Error('useRun needs a RunProvider')\n" })).toEqual(PASSING)
    })

    it('passes an id: a property name, a type, a case, an index and a compared literal', () => {
      expect(
        textsOf({
          'src/components/states.ts': [
            "type State = 'in progress' | 'done'",
            "const CHIP = { 'in progress': 'accent' }",
            "const chip = (state: State) => CHIP['in progress'] ?? (state === 'in progress' ? 1 : 2)",
            "switch (state) { case 'in progress': break }",
          ].join('\n'),
        }),
      ).toEqual(PASSING)
    })
  })
})
