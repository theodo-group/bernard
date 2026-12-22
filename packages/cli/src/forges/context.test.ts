import { coreSlots } from '@bernard/contracts/core/slots'
import { resolveSlots } from '@bernard/contracts/prompt/slots'
import { aPromptContext } from '@bernard/testing/render'
import { describe, expect, it } from 'vitest'
import { forgeContext } from './context.ts'

const descriptionSlot = (forge: Parameters<typeof forgeContext>[0]) =>
  resolveSlots(coreSlots, { values: {}, ctx: { ...aPromptContext(), forge: forgeContext(forge) } }).forge.description

describe('the default of the slot forge.description', () => {
  it('shows an image of a branch by its URL on GitHub', () => {
    expect(descriptionSlot({ type: 'github', waitForPushChecks: true })).toBe(
      'An image shows by its URL, `https://github.com/<owner>/<repo>/blob/<branch>/<file>?raw=true`.',
    )
  })

  it('shows an image of a branch by its URL on the host of a self-hosted GitLab', () => {
    expect(descriptionSlot({ type: 'gitlab', host: 'git.acme.test', waitForPushChecks: true })).toBe(
      'An image shows by its URL, `https://git.acme.test/<group>/<project>/-/raw/<branch>/<file>`.',
    )
  })

  it('gives no URL on Azure DevOps, and the length it cuts a description at', () => {
    expect(descriptionSlot({ type: 'azure-devops', waitForPushChecks: true })).toBe(
      'An image shows by its URL on the forge. The forge cuts a description at 4000 characters.',
    )
  })
})
