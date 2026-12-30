export function requiredField(
  answer: unknown,
  { name, tracker, call }: { name: string; tracker: string; call: string },
): string {
  const value = typeof answer === 'object' && answer !== null ? Reflect.get(answer, name) : undefined
  if ((typeof value === 'string' && value !== '') || typeof value === 'number') {
    return String(value)
  }
  throw new Error(`${tracker} answered no \`${name}\` to ${call}`)
}
