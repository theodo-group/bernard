import { describe, expect, it } from 'vitest'
import { createSecrets, SecretLeakError } from './secrets.ts'

const { redact, scan } = createSecrets([
  { name: 'GH_TOKEN', value: 'a-very-long-token-value' },
  { name: 'SHORT', value: 'abc' },
  { name: 'OTHER', value: 'another-long-value' },
])

const shapes = {
  'a GitHub key': ['github-key', `ghp_${'a1B2'.repeat(6)}`],
  'a fine-grained GitHub key': ['github-key', `github_pat_${'a1B2'.repeat(6)}`],
  'an AWS access key': ['aws-access-key', `AKIA${'IOSFODNN7EXAMPLE'}`],
  'an Anthropic key': ['anthropic-key', 'sk-ant-api03-abcdefghijklmnop1234'],
  'a JWT': ['jwt', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl'],
  'a private key': ['private-key', '-----BEGIN RSA PRIVATE KEY-----\nMIIBOgIBAAJB\n-----END RSA PRIVATE KEY-----'],
} as const

describe('redact', () => {
  it.each(Object.entries(shapes))('replaces %s with its marker', (_, [rule, secret]) => {
    expect(redact({ text: `before ${secret} after` })).toEqual({ text: `before [REDACTED:${rule}] after` })
  })

  it.each(Object.entries(shapes))('replaces %s preceded by an underscore with its marker', (_, [rule, secret]) => {
    expect(redact({ text: `KEY_${secret}` })).toEqual({ text: `KEY_[REDACTED:${rule}]` })
  })

  it('replaces the value of a secret variable with its name', () => {
    expect(redact({ text: 'token a-very-long-token-value here' })).toEqual({ text: 'token [REDACTED:GH_TOKEN] here' })
  })

  it('walks nested objects and arrays, and leaves other values alone', () => {
    expect(redact({ a: [{ b: 'x a-very-long-token-value' }], n: 3, ok: true, none: null })).toEqual({
      a: [{ b: 'x [REDACTED:GH_TOKEN]' }],
      n: 3,
      ok: true,
      none: null,
    })
  })

  it('redacts an object key that holds a secret value', () => {
    expect(redact({ 'used a-very-long-token-value': true })).toEqual({ 'used [REDACTED:GH_TOKEN]': true })
  })

  it('replaces a value of 8 characters, and leaves one of 7', () => {
    const { redact: edge } = createSecrets([
      { name: 'EIGHT', value: 'abcdefgh' },
      { name: 'SEVEN', value: 'ijklmno' },
    ])
    expect(edge({ text: 'x abcdefgh ijklmno' })).toEqual({ text: 'x [REDACTED:EIGHT] ijklmno' })
  })

  it('redacts a private key cut off before its END line', () => {
    expect(redact({ text: '-----BEGIN RSA PRIVATE KEY-----\nMIIBOgIBAAJB' })).toEqual({
      text: '[REDACTED:private-key]',
    })
  })

  it('redacts a value that holds another one whole, the longer first', () => {
    const { redact: overlap } = createSecrets([
      { name: 'SHORT', value: 'token-prefix-1234' },
      { name: 'LONG', value: 'token-prefix-1234-suffix' },
    ])
    expect(overlap({ text: 'is token-prefix-1234-suffix' })).toEqual({ text: 'is [REDACTED:LONG]' })
  })

  it('redacts a secret value that holds a quote or a newline', () => {
    const { redact: strange } = createSecrets([{ name: 'KEY', value: 'pa"ss\nword-long' }])
    expect(strange({ text: 'is pa"ss\nword-long' })).toEqual({ text: 'is [REDACTED:KEY]' })
  })

  it('changes nothing when it redacts twice', () => {
    const once = redact({ text: `a-very-long-token-value ${shapes['a JWT'][1]}` })
    expect(redact(once)).toEqual(once)
  })

  it('skips a too short value', () => {
    expect(redact({ text: 'abc here' })).toEqual({ text: 'abc here' })
  })

  it('skips an empty value, which would otherwise mark every position of the text', () => {
    expect(createSecrets([{ name: 'EMPTY', value: '' }]).redact({ text: 'plain' })).toEqual({ text: 'plain' })
  })
})

describe('scan', () => {
  it.each(Object.entries(shapes))('names the rule of %s', (_, [rule, secret]) => {
    expect(scan(`x ${secret}`)).toEqual([rule])
  })

  it.each(Object.entries(shapes))('names the rule of %s preceded by an underscore', (_, [rule, secret]) => {
    expect(scan(`KEY_${secret}`)).toEqual([rule])
  })

  it('names the variable of a known value, never the value', () => {
    const found = scan('leak: another-long-value')
    expect(found).toEqual(['OTHER'])
    expect(JSON.stringify(found)).not.toContain('another-long-value')
  })

  it('finds nothing in ordinary text', () => {
    expect(scan('nothing to see, abc')).toEqual([])
  })
})

describe('the refusal of a file that holds a secret', () => {
  it('spells out the line break of the file’s name', () => {
    expect(new SecretLeakError('a\nb.md', 'github-key').message).toBe('a\\u000ab.md matches the rule github-key')
  })
})
