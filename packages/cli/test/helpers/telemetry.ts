import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import type { CreateTelemetry } from '#cli/telemetry.ts'
import { runsDir } from '#cli/telemetry.ts'

export const createJsonlTelemetry: CreateTelemetry = (config, root) => jsonlTelemetry(runsDir(config, root))
