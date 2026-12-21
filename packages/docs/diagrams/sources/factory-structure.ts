import type { Diagram } from '../draw.ts'

export const diagram = {
  name: 'factory-structure',
  title: 'How the core and the overlay become the harness files',
  desc: 'The core and the overlay in .factory/ go through bernard sync, which writes the native files of the harness, .claude/, .pi/ or .github/, and the lock file factory.lock.json.',
  width: 880,
  height: 340,
  boxes: [
    { x: 20, y: 40, w: 220, h: 90, lines: ['Core', 'skills, agents, pipeline', 'shared and versioned'], tone: 'muted' },
    { x: 20, y: 190, w: 220, h: 110, lines: ['Overlay: .factory/', 'config, slots,', 'overrides, your skills'] },
    { x: 330, y: 110, w: 180, h: 100, lines: ['bernard sync', 'renders both'], tone: 'accent' },
    { x: 330, y: 260, w: 180, h: 60, lines: ['factory.lock.json', 'what the sync wrote'], tone: 'muted' },
    { x: 600, y: 40, w: 260, h: 60, lines: ['.claude/', 'Claude Code'] },
    { x: 600, y: 130, w: 260, h: 60, lines: ['.pi/', 'Pi'] },
    { x: 600, y: 220, w: 260, h: 60, lines: ['.github/', 'GitHub Copilot'] },
  ],
  arrows: [
    {
      points: [
        [240, 85],
        [330, 145],
      ],
    },
    {
      points: [
        [240, 245],
        [330, 175],
      ],
    },
    {
      points: [
        [510, 150],
        [600, 70],
      ],
    },
    {
      points: [
        [510, 160],
        [600, 160],
      ],
    },
    {
      points: [
        [510, 170],
        [600, 250],
      ],
    },
    {
      points: [
        [420, 210],
        [420, 260],
      ],
    },
  ],
  labels: [{ x: 730, y: 25, text: 'the one your config names', anchor: 'middle' }],
} satisfies Diagram
