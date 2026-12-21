export interface LineDocument {
  feature: string
  ticket: string | null
  seq: number
  at: string
  line: Record<string, unknown>
}

export interface FileDocument {
  feature: string
  ticket: string | null
  step: string
  attempt: number
  path: string
  content: string
}
