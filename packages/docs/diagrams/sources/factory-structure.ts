import type { Diagram } from '../draw.ts'

export const diagram = {
  name: 'factory-structure',
  title: 'How the core and the overlay reach the harness',
  desc: "The core and the overlay in .factory/ reach the harness two ways: bernard run gives each step's session its prompt when it starts, and bernard sync renders the skills the config declares into .claude/, .pi/ or .github/, with the lock file factory.lock.json.",
  width: 880,
  height: 370,
  boxes: [
    { x: 20, y: 40, w: 220, h: 90, lines: ['Core', 'prompts, slots,', 'subagents, pipeline'], tone: 'muted' },
    { x: 20, y: 200, w: 220, h: 110, lines: ['Overlay: .factory/', 'config, slots, skills,', 'your prompts'] },
    { x: 330, y: 20, w: 180, h: 90, lines: ['bernard run', 'a prompt per step,', 'at its launch'], tone: 'accent' },
    { x: 330, y: 160, w: 180, h: 90, lines: ['bernard sync', 'renders the', 'declared skills'], tone: 'accent' },
    { x: 330, y: 290, w: 180, h: 60, lines: ['factory.lock.json', 'what the sync wrote'], tone: 'muted' },
    { x: 600, y: 20, w: 260, h: 90, lines: ["A step's session", 'its prompt, its subagents'] },
    { x: 600, y: 150, w: 260, h: 50, lines: ['.claude/', 'Claude Code'] },
    { x: 600, y: 215, w: 260, h: 50, lines: ['.pi/', 'Pi'] },
    { x: 600, y: 280, w: 260, h: 50, lines: ['.github/', 'GitHub Copilot'] },
  ],
  arrows: [
    {
      points: [
        [240, 75],
        [330, 65],
      ],
    },
    {
      points: [
        [240, 230],
        [330, 90],
      ],
    },
    {
      points: [
        [240, 100],
        [330, 190],
      ],
    },
    {
      points: [
        [240, 255],
        [330, 215],
      ],
    },
    {
      points: [
        [510, 65],
        [600, 65],
      ],
    },
    {
      points: [
        [510, 195],
        [600, 175],
      ],
    },
    {
      points: [
        [510, 205],
        [600, 240],
      ],
    },
    {
      points: [
        [510, 215],
        [600, 305],
      ],
    },
    {
      points: [
        [420, 250],
        [420, 290],
      ],
    },
  ],
  labels: [{ x: 730, y: 140, text: 'the one your config names', anchor: 'middle' }],
} satisfies Diagram
