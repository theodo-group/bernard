import { readFileSync } from 'node:fs'
import { parseJson } from '@bernard/contracts/json'
import type { Page } from 'playwright'
import { z } from 'zod'

export const SHOT_LAUNCH_ID = 'launch-failed'

export type Shot = { name: string; route: string; ready: string[]; before?: (page: Page) => Promise<void> }

const ROLES = [
  'alert',
  'alertdialog',
  'application',
  'article',
  'banner',
  'blockquote',
  'button',
  'caption',
  'cell',
  'checkbox',
  'code',
  'columnheader',
  'combobox',
  'complementary',
  'contentinfo',
  'definition',
  'deletion',
  'dialog',
  'directory',
  'document',
  'emphasis',
  'feed',
  'figure',
  'form',
  'generic',
  'grid',
  'gridcell',
  'group',
  'heading',
  'img',
  'insertion',
  'link',
  'list',
  'listbox',
  'listitem',
  'log',
  'main',
  'marquee',
  'math',
  'meter',
  'menu',
  'menubar',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'navigation',
  'none',
  'note',
  'option',
  'paragraph',
  'presentation',
  'progressbar',
  'radio',
  'radiogroup',
  'region',
  'row',
  'rowgroup',
  'rowheader',
  'scrollbar',
  'search',
  'searchbox',
  'separator',
  'slider',
  'spinbutton',
  'status',
  'strong',
  'subscript',
  'superscript',
  'switch',
  'tab',
  'table',
  'tablist',
  'tabpanel',
  'term',
  'textbox',
  'time',
  'timer',
  'toolbar',
  'tooltip',
  'tree',
  'treegrid',
  'treeitem',
] as const satisfies readonly Parameters<Page['getByRole']>[0][]

const Locator = z.strictObject({ role: z.enum(ROLES), name: z.string().min(1) })

const Action = z.union([z.strictObject({ click: Locator }), z.strictObject({ waitFor: Locator })], {
  error: 'an action is { click: { role, name } } or { waitFor: { role, name } }, its role an ARIA role',
})

type Role = (typeof ROLES)[number]

type ShotPage = {
  getByRole(role: Role, options: { name: string }): { click(): Promise<void>; waitFor(): Promise<void> }
  waitForFunction(expression: string): Promise<unknown>
}

export const DeclaredShotsSchema = z
  .array(
    z.strictObject({
      name: z.string().regex(/^[a-z0-9-]+$/, 'a shot is named with [a-z0-9-]+, the name of its PNG'),
      route: z.string().startsWith('/'),
      ready: z.array(z.string().min(1)).min(1, 'a shot waits for at least one text the loaded page shows'),
      before: z.array(Action).optional(),
    }),
  )
  .superRefine((shots, ctx) => {
    const seen = new Set<string>()
    for (const [index, { name }] of shots.entries()) {
      if (seen.has(name)) {
        ctx.addIssue({ code: 'custom', path: [index, 'name'], message: `a second shot named ${name}` })
      }
      seen.add(name)
    }
  })

export type DeclaredShot = z.infer<typeof DeclaredShotsSchema>[number]

export function readShots(file: string): DeclaredShot[] {
  return parseJson(DeclaredShotsSchema, { text: readFileSync(file, 'utf8'), file })
}

export function toShots(
  declared: DeclaredShot[],
  served: { run: string; feature: string },
): (Omit<Shot, 'before'> & { before: (page: ShotPage) => Promise<void> })[] {
  return declared.map(({ name, route, ready, before = [] }) => ({
    name,
    route: route
      .replaceAll('{run}', served.run)
      .replaceAll('{feature}', served.feature)
      .replaceAll('{launch}', SHOT_LAUNCH_ID),
    ready,
    before: async (page) => {
      for (const action of before) {
        if ('click' in action) {
          await page.getByRole(action.click.role, { name: action.click.name }).click()
        } else {
          await page.getByRole(action.waitFor.role, { name: action.waitFor.name }).waitFor()
        }
      }
      await page.waitForFunction('document.getAnimations().length === 0')
    },
  }))
}
