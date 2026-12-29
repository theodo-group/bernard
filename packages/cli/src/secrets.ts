import type { Secret } from '@bernard/contracts/env'
import { shownPath } from '@bernard/orchestrator/shown-text'

/** The shapes of secrets found whatever variable holds them: GitHub, AWS and Anthropic keys, private keys, JWTs. */
const SHAPES: readonly { name: string; pattern: RegExp }[] = [
  { name: 'github-key', pattern: /(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g },
  { name: 'aws-access-key', pattern: /(?<![A-Za-z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Za-z0-9])/g },
  { name: 'anthropic-key', pattern: /(?<![A-Za-z0-9])sk-ant-[A-Za-z0-9_-]{16,}/g },
  {
    name: 'private-key',
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  },
  { name: 'jwt', pattern: /(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g },
]

/** A value shorter than this would redact ordinary words. */
const MIN_LENGTH = 8

export interface Secrets {
  /** A copy of the JSON value with every secret in its strings replaced by `[REDACTED:<name>]`. */
  redact: (value: unknown) => unknown
  /** The names of the rules that match the text: an env var name or a pattern name, never the matched text. */
  scan: (text: string) => string[]
}

/**
 * Finds secrets: the values of the secret variables the factory reads, then the built-in patterns (IDR records-and-resume).
 */
export function createSecrets(values: readonly Secret[]): Secrets {
  // Longest first, so that a value that holds another one is redacted whole.
  const known = values.filter(({ value }) => value.length >= MIN_LENGTH).sort((a, b) => b.value.length - a.value.length)

  const redactText = (text: string): string => {
    let out = text
    for (const { name, value } of known) {
      out = out.replaceAll(value, `[REDACTED:${name}]`)
    }
    for (const { name, pattern } of SHAPES) {
      out = out.replace(pattern, `[REDACTED:${name}]`)
    }
    return out
  }

  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') {
      return redactText(value)
    }
    if (Array.isArray(value)) {
      return value.map(walk)
    }
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [redactText(key), walk(item)]))
    }
    return value
  }

  return {
    redact: walk,
    scan: (text) => [
      ...known.filter(({ value }) => text.includes(value)).map(({ name }) => name),
      ...SHAPES.filter(({ pattern }) => new RegExp(pattern.source, pattern.flags).test(text)).map(({ name }) => name),
    ],
  }
}

/** Hides the userinfo of any URL: a remote may carry a token, and the session copies what it reads into the record. */
export function redactUserinfo(text: string): string {
  return text.replace(/(:\/\/)[^/\s]+@/g, '$1***@')
}

/** A session wrote a secret into a file the factory was about to commit. The message never holds the value: nor the file's name when that holds it. */
export class SecretLeakError extends Error {
  readonly file: string
  readonly rule: string

  constructor(file: string, rule: string) {
    super(`${shownPath(file)} matches the rule ${rule}`)
    this.file = file
    this.rule = rule
  }
}
