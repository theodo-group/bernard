export class RecordDivergence extends Error {
  readonly record: string
  readonly line: number
  readonly remove: boolean

  constructor(message: string, fix: { record: string; line: number; remove: boolean }) {
    super(message)
    this.record = fix.record
    this.line = fix.line
    this.remove = fix.remove
  }
}
