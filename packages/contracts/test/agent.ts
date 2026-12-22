import { freeText } from '#contracts/prompt/prompt.ts'

export const PROMPT = freeText('Do the step.')

export const agentStep = <O extends object>(options: O) => ({ prompt: PROMPT, ...options })

export const CORE_REVIEWERS = ['review-quality', 'review-security-bugs', 'review-tests']

export const coreStep = <O extends object>(options: O) => ({ prompt: { params: {} }, ...options })

export const recorded = <T>(value: T): T => JSON.parse(JSON.stringify(value))
