import type { Diagram } from '../draw.ts'

export const diagram = {
  name: 'feature-run',
  title: 'A feature, from its plan to its pull request',
  desc: 'The upstream steps feed the tickets step, which splits the plan into tickets. Each ticket goes through a graph of steps: implement, validate, code-review, apply-review and an ending. Gates ask a human or decide and log. A feature with tickets ends in one pull request (an upstream that ends the feature has none), and the run is recorded in the repo.',
  width: 1050,
  height: 290,
  boxes: [
    { x: 20, y: 40, w: 170, h: 70, lines: ['Upstream steps', 'your choice'] },
    { x: 210, y: 40, w: 150, h: 70, lines: ['Tickets', 'split the plan'] },
    { x: 380, y: 25, w: 648, h: 110, lines: [], tone: 'muted' },
    { x: 392, y: 62, w: 120, h: 50, lines: ['implement'] },
    { x: 518, y: 62, w: 120, h: 50, lines: ['validate'] },
    { x: 644, y: 62, w: 120, h: 50, lines: ['code-review'] },
    { x: 770, y: 62, w: 120, h: 50, lines: ['apply-review'] },
    { x: 896, y: 62, w: 120, h: 50, lines: ['ending'] },
    {
      x: 20,
      y: 190,
      w: 320,
      h: 70,
      lines: ['Downstream: one pull request', 'per feature, to the base branch'],
      tone: 'accent',
    },
    { x: 380, y: 190, w: 300, h: 70, lines: ['Gates', 'a human, or decide and log'], tone: 'accent' },
    { x: 740, y: 190, w: 288, h: 70, lines: ['Record', 'committed in your repo'], tone: 'muted' },
  ],
  arrows: [
    {
      points: [
        [190, 75],
        [210, 75],
      ],
    },
    {
      points: [
        [360, 75],
        [380, 75],
      ],
    },
    {
      points: [
        [530, 135],
        [530, 190],
      ],
    },
    {
      points: [
        [884, 135],
        [884, 190],
      ],
      dashed: true,
    },
    {
      points: [
        [380, 225],
        [340, 225],
      ],
    },
  ],
  labels: [
    { x: 394, y: 47, text: "Each ticket's graph of steps", bold: true },
    { x: 898, y: 168, text: 'writes' },
  ],
} satisfies Diagram
