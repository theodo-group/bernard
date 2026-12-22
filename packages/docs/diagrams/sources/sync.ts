import type { Diagram } from '../draw.ts'

export const diagram = {
  name: 'sync',
  title: 'What bernard sync reads and writes',
  desc: 'bernard sync reads the core and your overlay, loads the config and checks its slots, then renders the skills it declares, with their subagents, and the harness settings into the harness files and factory.lock.json. In CI, bernard sync --check fails when a file differs.',
  width: 940,
  height: 260,
  boxes: [
    { x: 20, y: 50, w: 200, h: 110, lines: ['Inputs', 'the core', 'your overlay', 'factory.config.ts'] },
    {
      x: 300,
      y: 50,
      w: 200,
      h: 110,
      lines: ['bernard sync', 'loads the config', 'fills the slots', 'renders its skills'],
      tone: 'accent',
    },
    {
      x: 580,
      y: 50,
      w: 300,
      h: 110,
      lines: ['Outputs', 'the skills and their subagents,', 'the harness settings', 'factory.lock.json'],
    },
    { x: 580, y: 200, w: 300, h: 40, lines: ['bernard sync --check in CI'], tone: 'muted' },
  ],
  arrows: [
    {
      points: [
        [220, 105],
        [300, 105],
      ],
    },
    {
      points: [
        [500, 105],
        [580, 105],
      ],
    },
    {
      points: [
        [730, 160],
        [730, 200],
      ],
    },
  ],
  labels: [{ x: 745, y: 185, text: 'fails on any difference' }],
} satisfies Diagram
