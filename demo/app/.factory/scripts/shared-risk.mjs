#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const request = JSON.parse(readFileSync(process.env.BERNARD_REQUEST, 'utf8'))
if (request.ticketsHandoffDir === undefined) {
  console.error(`ticket ${request.ticket}: the request names no ticketsHandoffDir`)
  process.exit(1)
}
const copy = join(request.ticketsHandoffDir, 'handoff.json')
const { sharedRisk } = JSON.parse(readFileSync(copy, 'utf8'))
if (typeof sharedRisk !== 'string' || sharedRisk.trim() === '') {
  console.error(`ticket ${request.ticket}: ${copy} holds no sharedRisk`)
  process.exit(1)
}
console.log(`ticket ${request.ticket} keeps in mind: ${sharedRisk}`)

writeFileSync(join(process.env.BERNARD_HANDOFF_DIR, 'result.json'), JSON.stringify({ handoff: { sharedRisk } }))
