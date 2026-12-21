import type { Diagram } from '../draw.ts'

export const diagram = {
  name: 'sync',
  title: 'What bernard sync reads and writes',
  desc: 'bernard sync reads the core and your overlay, resolves the config, fills the slots and applies the overrides, then writes the harness files and factory.lock.json. In CI, bernard sync --check fails when a file differs.',
  width: 940,
  height: 260,
  boxes: [
    { x: 20, y: 50, w: 200, h: 110, lines: ['Inputs', 'the core', 'your overlay', 'factory.config.ts'] },
    {
      x: 300,
      y: 50,
      w: 200,
      h: 110,
      lines: ['bernard sync', 'resolves the config', 'fills the slots', 'applies the overrides'],
      tone: 'accent',
    },
    { x: 580, y: 50, w: 300, h: 110, lines: ['Outputs', 'the harness files', 'factory.lock.json'] },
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
