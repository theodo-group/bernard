export type Method = 'GET' | 'POST' | 'PUT'

export async function checked(
  response: Response,
  { method, path }: { method: Method; path: string },
): Promise<Response> {
  if (!response.ok) {
    throw new Error(`Asana answered ${response.status} to ${method} ${path}: ${await response.text()}`)
  }
  return response
}

export function field(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, name) : undefined
}

export async function data(response: Response): Promise<unknown> {
  return field(await response.json(), 'data')
}
