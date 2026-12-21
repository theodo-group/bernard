/** The response, or an error that names the call and gives GitHub's answer when it is not a success. */
export async function checked(
  response: Response,
  { method, path }: { method: 'GET' | 'POST'; path: string },
): Promise<Response> {
  if (!response.ok) {
    throw new Error(`GitHub answered ${response.status} to ${method} ${path}: ${await response.text()}`)
  }
  return response
}

/** One field of a JSON object GitHub answered, or undefined. */
export function field(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, name) : undefined
}

export function numberOf(key: string): string {
  return key.replace(/^#/, '')
}
