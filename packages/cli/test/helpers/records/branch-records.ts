import { createBranchRecordReads } from '#cli/adapters/git/record-reads.ts'
import { createBranchRecords } from '#cli/adapters/git/records.ts'
import type { CreateRecordReads, CreateRecords } from '#cli/records/port.ts'

/** The wiring of a project that keeps its records on a branch, as the tests' projects do. */
export const branchRecords: CreateRecords = (config, context) => {
  if (config.type !== 'branch') {
    throw new Error(`the records adapter is ${config.type}, not a branch`)
  }
  return createBranchRecords(config, context)
}

export const branchRecordReads: CreateRecordReads = (config, context) => {
  if (config.type !== 'branch') {
    throw new Error(`the records adapter is ${config.type}, not a branch`)
  }
  return createBranchRecordReads(config, context)
}
