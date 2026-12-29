import { FeatureName, TicketId } from '@bernard/contracts/ids'
import { describe, expect, it } from 'vitest'
import { isFeatureWorkspace, workspaceName } from './workspace-name.ts'

const feature = FeatureName.parse('invoices')

describe('a workspace name', () => {
  it('ends a feature’s workspace with plan', () => {
    expect(workspaceName(feature)).toBe('invoices-plan')
  })

  it('ends a ticket’s workspace with its id', () => {
    expect(workspaceName(feature, TicketId.parse('01'))).toBe('invoices-01')
  })

  it.each([
    { ticket: 'plan', name: 'invoices-plan-x' },
    { ticket: 'api-plan', name: 'invoices-api-plan-x' },
    { ticket: 'x', name: 'invoices-x-x' },
    { ticket: 'api-x', name: 'invoices-api-x-x' },
    { ticket: 'planning', name: 'invoices-planning' },
  ])('names the ticket $ticket workspace $name', ({ ticket, name }) => {
    expect(workspaceName(feature, TicketId.parse(ticket))).toBe(name)
  })

  it('keeps two tickets of one feature apart', () => {
    const names = ['api-plan', 'api-plan-x', 'api', 'plan', 'plan-x'].map((ticket) =>
      workspaceName(feature, TicketId.parse(ticket)),
    )

    expect(new Set(names).size).toBe(names.length)
  })

  it('truncates the feature to keep a ticket’s name within 32 characters', () => {
    const long = FeatureName.parse('a-very-long-feature-name-for-invoices')

    expect(workspaceName(long, TicketId.parse('api-plan'))).toBe('a-very-long-feature-n-api-plan-x')
    expect(workspaceName(long)).toBe('a-very-long-feature-name-fo-plan')
  })
})

describe('whether a workspace is a feature’s', () => {
  it.each([
    { ticket: undefined, feature: true },
    { ticket: '01', feature: false },
    { ticket: 'plan', feature: false },
    { ticket: 'api-plan', feature: false },
  ])('is $feature for the workspace of ticket $ticket', ({ ticket, feature: expected }) => {
    expect(isFeatureWorkspace(workspaceName(feature, ticket === undefined ? undefined : TicketId.parse(ticket)))).toBe(
      expected,
    )
  })
})
