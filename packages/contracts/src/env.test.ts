import { describe, expect, expectTypeOf, it } from 'vitest'
import { type EnvSpec, missingOf, readEnv, secretsOf, variablesOf } from './env.ts'

const SPEC = {
  token: { name: 'A_TOKEN', secret: true },
  url: { name: 'A_URL', secret: false },
  other: { name: 'OTHER_TOKEN', secret: true },
} as const satisfies EnvSpec

describe('readEnv', () => {
  it('reads each variable of the spec under its key, and nothing else', () => {
    expect(readEnv(SPEC, { A_TOKEN: 'token', A_URL: 'https://a', PATH: '/bin' })).toEqual({
      token: 'token',
      url: 'https://a',
    })
  })

  it('leaves out a variable that is unset or empty', () => {
    expect(readEnv(SPEC, { A_TOKEN: '', A_URL: undefined })).toEqual({})
  })

  it('returns no environment a process can start with', () => {
    expectTypeOf(readEnv(SPEC, {})).not.toExtend<Record<string, string | undefined>>()
  })
})

describe('variablesOf', () => {
  it('names each variable that has a value', () => {
    expect(variablesOf(SPEC, { token: 'token', url: '' })).toEqual({ A_TOKEN: 'token' })
  })
})

describe('secretsOf', () => {
  it('keeps the secret variables that have a value, under their name', () => {
    expect(secretsOf(SPEC, { token: 'token', url: 'https://a' })).toEqual([{ name: 'A_TOKEN', value: 'token' }])
  })
})

describe('missingOf', () => {
  it('names each variable that has no value', () => {
    expect(missingOf(SPEC, { url: 'https://a' })).toEqual(['A_TOKEN', 'OTHER_TOKEN'])
  })
})
