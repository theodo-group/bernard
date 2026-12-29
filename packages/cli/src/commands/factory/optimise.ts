import { join } from 'node:path'
import { readEnv } from '@bernard/contracts/env'
import type { Cli } from '#cli/commands/line/cli.ts'
import { loadConfig } from '#cli/config.ts'
import { digest } from '#cli/optimise/digest.ts'
import { scope, tickets } from '#cli/optimise/optimise.ts'
import { requestOf, STEP_ENV, writeAnswer } from './step-io.ts'

export async function runOptimiseDigest({ cwd, wiring }: Cli) {
  const digested = await digest({ cwd, createRecordReads: wiring.createRecordReads, env: process.env })
  if (readEnv(STEP_ENV, process.env).handoffDir === undefined) {
    console.log(JSON.stringify(digested, null, 2))
    return
  }
  writeAnswer({ handoff: digested })
  console.log(`✓ ${digested.features.length} feature(s) to analyse`)
}

export async function runOptimiseStep({ cwd, wiring }: Cli, command: 'optimise scope' | 'optimise tickets') {
  const { feature } = requestOf({ command, pipeline: 'optimise' })
  const config = await loadConfig(join(cwd, '.factory'))
  const options = { cwd, feature, featuresFolder: config.paths.features }
  if (command === 'optimise scope') {
    const features = await scope({ ...options, createRecordReads: wiring.createRecordReads, env: process.env })
    console.log(`✓ ${features.length} feature(s) to analyse`)
    return
  }
  const written = tickets(options)
  writeAnswer({ handoff: { tickets: written } })
  console.log(`✓ ticket ${written.map(({ id }) => id).join(', ')} written`)
}
