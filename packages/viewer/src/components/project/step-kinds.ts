import type { StepKind } from '@bernard/contracts/step/step'
import { Person, Sparkles, Terminal } from '@gravity-ui/icons'
import type { StepRow } from '#viewer/shared/project.ts'

// Warning: the icons follow the feature page's (components/step-node.tsx), and the marks stand for them in a Mermaid diagram,
// which draws text only.
export const STEP_KINDS = {
  ai: { Icon: Sparkles, mark: '✨', label: 'project.stepKinds.ai' },
  command: { Icon: Terminal, mark: '💻', label: 'project.stepKinds.command' },
  human: { Icon: Person, mark: '👤', label: 'project.stepKinds.human' },
} as const satisfies Record<StepKind, { Icon: typeof Sparkles; mark: string; label: string }>

export function markStepKinds(mermaid: string, steps: StepRow[]): string {
  const markOf = new Map(steps.map(({ step, stepKind }) => [step, stepKind && STEP_KINDS[stepKind].mark]))
  return mermaid
    .split('\n')
    .map((line) => {
      const [, open, name, rest] = /^(\s*state ")([^"]+)(" as .*)$/.exec(line) ?? []
      const mark = name === undefined ? undefined : markOf.get(name)
      return mark === undefined ? line : `${open}${mark} ${name}${rest}`
    })
    .join('\n')
}
