import { afterAll } from 'vitest'
import { blockedTools } from './helpers/machine/blocked-tools.ts'

// biome-ignore lint/style/noProcessEnv: the tests that run on the machine's PATH find the blocked tools first
process.env.PATH = `${blockedTools.bin}:${process.env.PATH}`

// WARNING: a blocked tool that fails is not enough: the code under test may go on without it, as the credential check does.
afterAll(blockedTools.refuseCalls)
