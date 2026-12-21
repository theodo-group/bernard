import { z } from 'zod'

export function permissionFlags({ trusted }: { trusted: string[] }): string[] {
  const settings =
    trusted.length > 0 ? ['--settings', JSON.stringify({ autoMode: { environment: ['$defaults', ...trusted] } })] : []
  return ['--permission-mode', 'auto', '--permission-prompts', 'none', ...settings]
}

const InitLineSchema = z.looseObject({
  type: z.literal('system'),
  subtype: z.literal('init'),
  permissionMode: z.string().optional(),
})

export function checkPermissionMode(lines: unknown[]): void {
  const init = lines.map((line) => InitLineSchema.safeParse(line)).find((line) => line.success)?.data
  if (init !== undefined && init.permissionMode !== 'auto') {
    throw new Error(
      `the session started in permission mode "${init.permissionMode ?? 'unknown'}", not "auto": auto mode is off for this account or this machine`,
    )
  }
}

const DenialSchema = z.looseObject({ tool_name: z.string(), tool_input: z.record(z.string(), z.unknown()).optional() })

export function deniedActions(denials: unknown): string {
  const parsed = z.array(DenialSchema).safeParse(denials)
  if (!parsed.success || parsed.data.length === 0) {
    return ''
  }
  const actions = parsed.data.map(
    (denial) => `${denial.tool_name} ${JSON.stringify(denial.tool_input ?? {}).slice(0, 200)}`,
  )
  return `; denied: ${actions.join(', ')}`
}
