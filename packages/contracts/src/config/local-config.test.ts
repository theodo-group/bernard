import { describe, expectTypeOf, it } from 'vitest'
import type { LOCAL_CONFIG_KEYS, LocalConfigInput } from './local-config.ts'

describe('the config', () => {
  it('types the local config with the keys of its allow-list', () => {
    type Paths<T> = {
      [K in keyof T & string]: K extends 'adapters' ? `adapters.${keyof NonNullable<T[K]> & string}` : K
    }[keyof T & string]
    expectTypeOf<Paths<Required<LocalConfigInput>>>().toEqualTypeOf<(typeof LOCAL_CONFIG_KEYS)[number]>()
  })
})
