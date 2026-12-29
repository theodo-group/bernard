interface EnvVar {
  readonly name: string
  readonly secret: boolean
}

export type EnvSpec = Readonly<Record<string, EnvVar>>

// Warning: `notAProcessEnv` is never set. It keeps what `readEnv` returns from passing for the environment of a process, which would start without its PATH.
export type EnvOf<S extends EnvSpec> = {
  readonly [K in keyof S | 'notAProcessEnv']?: K extends 'notAProcessEnv' ? true : string
}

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
  return Object.assign<EnvOf<S>, Record<string, string>>({}, env)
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
  return Object.entries(spec).flatMap(([key, { name }]) => (valueIn(env, key) ? [] : [name]))
}

function entries<S extends EnvSpec>(spec: S, env: EnvOf<S>): (EnvVar & { value: string })[] {
  return Object.entries(spec).flatMap(([key, variable]) => {
    const value = valueIn(env, key)
    return value ? [{ ...variable, value }] : []
  })
}

function valueIn(env: object, key: string): string | undefined {
  const value: unknown = Reflect.get(env, key)
  return typeof value === 'string' ? value : undefined
}
