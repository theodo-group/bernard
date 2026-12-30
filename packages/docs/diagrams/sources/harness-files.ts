import type { Diagram } from '../draw.ts'

export const diagram = {
  name: 'harness-files',
  title: 'The files each harness gets',
  desc: 'Claude Code gets .claude/ with skills, agents, the sync hook and settings. Pi gets .pi/ with skills, agents and settings. GitHub Copilot gets .github/ with skills and agents. All three also get .factory/README.md and .factory/factory.lock.json.',
  width: 900,
  height: 350,
  boxes: [
    { x: 20, y: 30, w: 210, h: 70, lines: ['claude-code', "harness: 'claude-code'"] },
    { x: 20, y: 120, w: 210, h: 70, lines: ['pi', "harness: 'pi'"] },
    { x: 20, y: 210, w: 210, h: 70, lines: ['copilot', "harness: 'copilot'"] },
    {
      x: 300,
      y: 30,
      w: 580,
      h: 70,
      lines: ['.claude/', 'skills/, agents/, hooks/sync-factory.sh, settings.json'],
      tone: 'accent',
    },
    { x: 300, y: 120, w: 580, h: 70, lines: ['.pi/', 'skills/, agents/, settings.json'], tone: 'accent' },
    { x: 300, y: 210, w: 580, h: 70, lines: ['.github/', 'skills/, agents/ (*.agent.md)'], tone: 'accent' },
    {
      x: 300,
      y: 300,
      w: 580,
      h: 40,
      lines: ['.factory/README.md and factory.lock.json, whichever the harness'],
      tone: 'muted',
    },
  ],
  arrows: [
    {
      points: [
        [230, 65],
        [300, 65],
      ],
    },
    {
      points: [
        [230, 155],
        [300, 155],
      ],
    },
    {
      points: [
        [230, 245],
        [300, 245],
      ],
    },
  ],
} satisfies Diagram
