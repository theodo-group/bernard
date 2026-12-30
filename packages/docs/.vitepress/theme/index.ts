import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import { h } from 'vue'
import './custom.css'
import { GlossaryTooltip } from './glossary-tooltip.ts'

// `bernard view` serves the run viewer at / and the site under /docs/ (IDR packaging-and-process): the switch is a plain link to /.
const viewerSwitch = () => h('a', { class: 'viewer-switch', href: '/', target: '_self' }, 'Run viewer')

export default {
  extends: DefaultTheme,
  Layout: () =>
    h(DefaultTheme.Layout, null, {
      'nav-bar-content-after': viewerSwitch,
      'nav-screen-content-after': viewerSwitch,
      'layout-bottom': () => h(GlossaryTooltip),
    }),
} satisfies Theme
