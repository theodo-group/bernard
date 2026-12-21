import { tmux } from '#cli/adapters/tmux/supervisor.ts'
import { none } from '#cli/runners/none.ts'
import type { Supervisors } from '#cli/runners/supervisor.ts'

export const SUPERVISORS: Supervisors = { none, tmux }
