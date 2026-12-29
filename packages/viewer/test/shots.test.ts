import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '@bernard/testing/temp-folder'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { docShots, shotsOf } from '#viewer/screenshots/shoot.ts'
import { DeclaredShotsSchema, readShots, toShots } from '#viewer/screenshots/shots.ts'

const SAMPLE = join(import.meta.dirname, '..', 'screenshots', 'sample-shots.json')
const SERVED = { run: '20261104-091500', feature: 'expense-reports' }

const aPage = () => {
  const calls: string[] = []
  const page = {
    getByRole: (role: string, { name }: { name: string }) => ({
      click: async () => {
        calls.push(`click ${role} ${name}`)
      },
      waitFor: async () => {
        calls.push(`waitFor ${role} ${name}`)
      },
    }),
    waitForFunction: async (expression: string) => {
      calls.push(`waitForFunction ${expression}`)
    },
  }
  return { page, calls }
}

let dir: string

beforeEach(() => {
  dir = tempFolder('bernard-shots-')
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

const aShotsFile = (shots: unknown) => {
  const file = join(dir, 'shots.json')
  writeFileSync(file, typeof shots === 'string' ? shots : JSON.stringify(shots))
  return file
}

describe('the doc shots', () => {
  it('lists the seven doc shots by name and route', () => {
    expect(docShots(SERVED).map(({ name, route }) => ({ name, route }))).toEqual([
      { name: 'home', route: '/' },
      { name: 'run', route: '/features/expense-reports' },
      { name: 'session', route: '/features/expense-reports?attempt=20261104-091500/ticket-02/implement-1' },
      { name: 'handoff', route: '/features/expense-reports?attempt=20261104-091500/ticket-02/implement-1' },
      { name: 'select', route: '/features/expense-reports' },
      { name: 'earlier', route: '/features/expense-reports?run=20261103-141000' },
      { name: 'project', route: '/project' },
    ])
  })

  it('keeps the actions of the handoff, select and project doc shots', () => {
    expect(docShots(SERVED).map(({ name, before }) => [name, typeof before === 'function'])).toEqual([
      ['home', false],
      ['run', false],
      ['session', false],
      ['handoff', true],
      ['select', true],
      ['earlier', false],
      ['project', true],
    ])
  })

  it('shoots the doc shots when no shots file is given', () => {
    expect(shotsOf(undefined)).toBe(docShots)
  })
})

describe('the declared shots', () => {
  it('shoots the shots of the file when one is given', () => {
    const file = aShotsFile([{ name: 'project-page', route: '/project', ready: ['payroll-export'] }])
    expect(shotsOf(file)(SERVED).map(({ name, route, ready }) => ({ name, route, ready }))).toEqual([
      { name: 'project-page', route: '/project', ready: ['payroll-export'] },
    ])
  })

  it("replaces every {run} and {feature} of a route with the ids of the fixture's run", () => {
    const [shot] = toShots(
      [{ name: 'twice', route: '/features/{feature}?attempt={run}/a&run={run}', ready: ['expense-reports'] }],
      {
        run: 'R-1',
        feature: 'F-2',
      },
    )
    expect(shot?.route).toBe('/features/F-2?attempt=R-1/a&run=R-1')
  })

  it("replaces {launch} of a route with the id of the fixture's launch", () => {
    const [shot] = toShots([{ name: 'launch', route: '/launches/{launch}', ready: ['payroll-export'] }], SERVED)
    expect(shot?.route).toBe('/launches/launch-failed')
  })

  it('clicks and waits for each element of before by its role and name, in order, then waits for the animations', async () => {
    const [shot] = toShots(
      [
        {
          name: 'select',
          route: '/',
          ready: ['expense-reports'],
          before: [
            { click: { role: 'button', name: 'Run' } },
            { waitFor: { role: 'listbox', name: 'Runs' } },
            { click: { role: 'option', name: 'earlier' } },
          ],
        },
      ],
      SERVED,
    )
    const { page, calls } = aPage()
    await shot?.before(page)
    expect(calls).toEqual([
      'click button Run',
      'waitFor listbox Runs',
      'click option earlier',
      'waitForFunction document.getAnimations().length === 0',
    ])
  })

  it('waits for the animations of a shot with no before', async () => {
    const [shot] = toShots([{ name: 'home', route: '/', ready: ['expense-reports'] }], SERVED)
    const { page, calls } = aPage()
    await shot?.before(page)
    expect(calls).toEqual(['waitForFunction document.getAnimations().length === 0'])
  })

  it('parses the sample shot with the exported schema', () => {
    const sample = JSON.parse(readFileSync(SAMPLE, 'utf8'))
    expect(DeclaredShotsSchema.parse(sample)).toEqual([
      {
        name: 'handoff',
        route: '/features/{feature}?attempt={run}/ticket-02/implement-1',
        ready: ['Reprises', 'ticket-02: human-review'],
        before: [{ click: { role: 'tab', name: 'Handoff' } }, { waitFor: { role: 'table', name: 'criteria' } }],
      },
    ])
  })

  it('rejects a file that is not JSON', () => {
    const file = aShotsFile('[{ name: ')
    expect(() => readShots(file)).toThrow(new RegExp(`^${file} is not JSON: `))
  })

  it('rejects a shot with no ready text', () => {
    const file = aShotsFile([{ name: 'home', route: '/', ready: [] }])
    expect(() => readShots(file)).toThrow('a shot waits for at least one text the loaded page shows\n  → at [0].ready')
  })

  it('rejects a route that does not start with /', () => {
    const file = aShotsFile([{ name: 'home', route: 'project', ready: ['expense-reports'] }])
    expect(() => readShots(file)).toThrow('→ at [0].route')
  })

  it('rejects two shots with the same name', () => {
    const file = aShotsFile([
      { name: 'handoff', route: '/', ready: ['expense-reports'] },
      { name: 'handoff', route: '/project', ready: ['expense-reports'] },
    ])
    expect(() => readShots(file)).toThrow('a second shot named handoff\n  → at [1].name')
  })

  it('rejects an unknown action', () => {
    const file = aShotsFile([
      { name: 'home', route: '/', ready: ['expense-reports'], before: [{ hover: { role: 'tab', name: 'x' } }] },
    ])
    expect(() => readShots(file)).toThrow('an action is { click: { role, name } } or { waitFor: { role, name } }')
  })

  it('rejects an action on an unknown role', () => {
    const file = aShotsFile([
      { name: 'home', route: '/', ready: ['expense-reports'], before: [{ click: { role: 'knob', name: 'x' } }] },
    ])
    expect(() => readShots(file)).toThrow('its role an ARIA role\n  → at [0].before[0]')
  })

  it.each(['Home', 'home_page', '../home', ''])('rejects a shot named %j', (name) => {
    const file = aShotsFile([{ name, route: '/', ready: ['expense-reports'] }])
    expect(() => readShots(file)).toThrow('a shot is named with [a-z0-9-]+, the name of its PNG')
  })

  it('accepts a shot named with lowercase letters, digits and dashes', () => {
    const file = aShotsFile([{ name: 'run-2', route: '/', ready: ['expense-reports'] }])
    expect(readShots(file)).toEqual([{ name: 'run-2', route: '/', ready: ['expense-reports'] }])
  })
})
