const EXCERPT_LINES = 5

export function excerptOf(output: string, code: number): string {
  if (output.trim() === '') {
    return `the run session ended at once with code ${code}, with no output`
  }
  const lines = output.trim().split('\n')
  const error = lines.findLastIndex((line) => line.startsWith('✗ '))
  if (error === -1) {
    return lines.slice(-EXCERPT_LINES).join('\n')
  }
  const end = lines.findIndex((line, index) => index > error && line.trim() === '')
  return lines.slice(error, end === -1 ? undefined : end).join('\n')
}
