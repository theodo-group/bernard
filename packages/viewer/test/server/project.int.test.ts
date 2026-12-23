import { describe, expect, it } from 'vitest'
import { createApi } from '#viewer/server/api.ts'
import type { ExportInterventions, Project, ProjectFilters, ReadProject } from '#viewer/shared/project.ts'
import { listen, setUpViewer, telemetry } from '#viewer/test/helpers.ts'

setUpViewer()

const PROJECT: Project = {
  config: {
    defaultPipeline: 'default',
    pipelines: [{ name: 'default', upstream: ['plan'], graphs: [{ name: 'ticket', mermaid: 'stateDiagram-v2' }] }],
    steps: [],
    adapters: { forge: { type: 'github' }, records: { type: 'branch' }, telemetry: { type: 'jsonl' } },
  },
  features: [],
  totals: { features: 0, ticketsDone: 0, ticketsTotal: 0, attempts: 0, timedAttempts: 0, durationMs: 0 },
  steps: [],
  interventions: {
    list: [],
    byStep: { steps: {}, unknown: 0 },
    matrix: { steps: [], rows: [] },
    trend: { week: [], month: [] },
    firstPass: { ticketsClean: 0, ticketsDelivered: 0 },
    byFactory: [],
  },
  skipped: [],
}

async function serving(readProject: ReadProject | undefined): Promise<string> {
  const middleware = createApi(telemetry, { readProject })
  return listen((request, response) => middleware(request, response, () => response.end('the page')))
}

const get = async (url: string) => {
  const response = await fetch(url)
  return [response.status, await response.json()]
}

describe('the viewer API of the project page', () => {
  it('answers the project the CLI builds for the reading, with no filter when the query holds none', async () => {
    const asked: [ProjectFilters, string][] = []
    const url = await serving(async (filters, reading) => {
      asked.push([filters, reading])
      return PROJECT
    })

    expect(await get(`${url}/api/project?reading=one`)).toEqual([200, PROJECT])
    expect(asked).toEqual([[{}, 'one']])
  })

  it('forwards the states and the dates of the query to the project', async () => {
    const asked: ProjectFilters[] = []
    const url = await serving(async (filters) => {
      asked.push(filters)
      return PROJECT
    })

    await get(`${url}/api/project?reading=one&state=blocked&state=in%20progress&from=2026-10-01&to=2026-10-31`)
    await get(`${url}/api/project?reading=one&from=2026-10-01`)
    await get(`${url}/api/project?reading=one&state=done`)
    await get(`${url}/api/project?reading=one&feature=DATA-14&feature=payroll&step=implement`)

    expect(asked).toEqual([
      { states: ['blocked', 'in progress'], from: '2026-10-01', to: '2026-10-31' },
      { from: '2026-10-01' },
      { states: ['done'] },
      { features: ['DATA-14', 'payroll'], steps: ['implement'] },
    ])
  })

  it('forwards the steps and the use cases of the query to the project', async () => {
    const asked: ProjectFilters[] = []
    const url = await serving(async (filters) => {
      asked.push(filters)
      return PROJECT
    })

    await get(`${url}/api/project?reading=one&step=implement&step=validate&feature=PAY-14&feature=leave-requests`)
    await get(`${url}/api/project?reading=one&feature=leave-requests&from=2026-10-01`)

    expect(asked).toEqual([
      { steps: ['implement', 'validate'], features: ['PAY-14', 'leave-requests'] },
      { from: '2026-10-01', features: ['leave-requests'] },
    ])
  })

  it('refuses a state that is none, a date that is not YYYY-MM-DD and a query with no reading, without asking the project', async () => {
    let calls = 0
    const url = await serving(async () => {
      calls += 1
      return PROJECT
    })

    expect(await get(`${url}/api/project?reading=one&state=finished`)).toEqual([
      400,
      { error: 'no such state: finished' },
    ])
    expect(await get(`${url}/api/project?reading=one&from=yesterday`)).toEqual([
      400,
      { error: 'from is a date, YYYY-MM-DD' },
    ])
    expect(await get(`${url}/api/project?reading=one&to=2026-13`)).toEqual([400, { error: 'to is a date, YYYY-MM-DD' }])
    expect(await get(`${url}/api/project`)).toEqual([400, { error: 'reading names the page’s reading of the records' }])
    expect(calls).toBe(0)
  })

  it('answers 404 with an error when the viewer was given no project', async () => {
    const url = await serving(undefined)

    expect(await get(`${url}/api/project?reading=one`)).toEqual([
      404,
      { error: expect.stringContaining('no project page') },
    ])
  })

  it('answers 500 with a generic message, keeping the error the project throws out of the response', async () => {
    const url = await serving(async () => {
      throw new Error('git fetch https://token@example.com/repo.git failed')
    })

    expect(await get(`${url}/api/project?reading=one`)).toEqual([500, { error: 'the run could not be read' }])
  })
})

type ExportRequest = Parameters<ExportInterventions>[1]

async function exporting(exportInterventions: ExportInterventions | undefined): Promise<string> {
  const middleware = createApi(telemetry, { exportInterventions })
  return listen((request, response) => middleware(request, response, () => response.end('the page')))
}

describe('the viewer API of the export of the interventions', () => {
  it('answers the CSV the CLI renders, as a file to download', async () => {
    const url = await exporting(async () => 'period,tracker_key,title,step,interventions\n')

    const response = await fetch(`${url}/api/project/interventions.csv?reading=one`)

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="interventions.csv"')
    expect(await response.text()).toBe('period,tracker_key,title,step,interventions\n')
  })

  it('answers the HTML page the CLI renders, as a file to download', async () => {
    const url = await exporting(async () => '<!doctype html>\n')

    const response = await fetch(`${url}/api/project/interventions.html?reading=one`)

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="interventions.html"')
    expect(await response.text()).toBe('<!doctype html>\n')
  })

  it('forwards the period, the use cases, the steps, the trend period and the reading of the query', async () => {
    const asked: [ProjectFilters, ExportRequest][] = []
    const url = await exporting(async (filters, request) => {
      asked.push([filters, request])
      return ''
    })

    await fetch(
      `${url}/api/project/interventions.csv?reading=one&from=2026-10-01&to=2026-10-31&feature=DATA-14&step=review`,
    )
    await fetch(`${url}/api/project/interventions.html?reading=two&by=week`)

    expect(asked).toEqual([
      [
        { from: '2026-10-01', to: '2026-10-31', features: ['DATA-14'], steps: ['review'] },
        { format: 'csv', by: 'month', reading: 'one' },
      ],
      [{}, { format: 'html', by: 'week', reading: 'two' }],
    ])
  })

  it('refuses a trend period that is none, a date that is not YYYY-MM-DD and a query with no reading, without exporting', async () => {
    let calls = 0
    const url = await exporting(async () => {
      calls += 1
      return ''
    })

    expect(await get(`${url}/api/project/interventions.csv?reading=one&by=year`)).toEqual([
      400,
      { error: 'by is one of week, month' },
    ])
    expect(await get(`${url}/api/project/interventions.csv?reading=one&from=yesterday`)).toEqual([
      400,
      { error: 'from is a date, YYYY-MM-DD' },
    ])
    expect(await get(`${url}/api/project/interventions.html`)).toEqual([
      400,
      { error: 'reading names the page’s reading of the records' },
    ])
    expect(calls).toBe(0)
  })

  it('answers 404 for a format it does not export', async () => {
    const url = await exporting(async () => '')

    expect(await get(`${url}/api/project/interventions.pdf?reading=one`)).toEqual([404, { error: 'not found' }])
  })

  it('answers 404 with an error when the viewer was given no export', async () => {
    const url = await exporting(undefined)

    expect(await get(`${url}/api/project/interventions.csv?reading=one`)).toEqual([
      404,
      { error: expect.stringContaining('no project page') },
    ])
  })

  it('answers 500 with a generic message, keeping the error the export throws out of the response', async () => {
    const url = await exporting(async () => {
      throw new Error('git fetch https://token@example.com/repo.git failed')
    })

    expect(await get(`${url}/api/project/interventions.csv?reading=one`)).toEqual([
      500,
      { error: 'the run could not be read' },
    ])
  })
})
