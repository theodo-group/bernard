interface EnvVar {
  readonly name: string
  readonly secret: boolean
}

export type EnvSpec = Readonly<Record<string, EnvVar>>

export type EnvOf<S extends EnvSpec> = { readonly [K in keyof S]?: string }

export interface Secret {
  name: string
  value: string
}

export function readEnv<S extends EnvSpec>(spec: S, source: Record<string, string | undefined>): EnvOf<S> {
  const env: Record<string, string> = {}
  for (const [key, { name }] of Object.entries(spec)) {
    const value = source[name]
    if (value) {
      env[key] = value
    }
  }
  return env
}

export function variablesOf<S extends EnvSpec>(spec: S, env: EnvOf<S>): Record<string, string> {
  return Object.fromEntries(entries(spec, env).map(({ name, value }) => [name, value]))
}

export function secretsOf<S extends EnvSpec>(spec: S, env: EnvOf<S>): Secret[] {
  return entries(spec, env)
    .filter(({ secret }) => secret)
    .map(({ name, value }) => ({ name, value }))
}

export function missingOf<S extends EnvSpec>(spec: S, env: EnvOf<S>): string[] {
  const values: Readonly<Record<string, string | undefined>> = env
  return Object.entries(spec).flatMap(([key, { name }]) => (values[key] ? [] : [name]))
}

function entries<S extends EnvSpec>(spec: S, env: EnvOf<S>): (EnvVar & { value: string })[] {
  const values: Readonly<Record<string, string | undefined>> = env
  return Object.entries(spec).flatMap(([key, variable]) => {
    const value = values[key]
    return value ? [{ ...variable, value }] : []
  })
}
