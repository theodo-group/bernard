import { defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

const TOOLTIP_ID = 'glossary-tooltip'
const GAP = 8

const termOf = (event: Event) =>
  event.target instanceof Element ? event.target.closest<HTMLElement>('.glossary-term') : null

/** The definition of the glossary term under the pointer or the focus, above it, or below when there is no room. */
export const GlossaryTooltip = defineComponent(() => {
  const definition = ref('')
  const position = ref({ left: '0px', top: '0px' })
  const tooltip = ref<HTMLElement>()
  let shown: HTMLElement | undefined

  const hide = () => {
    shown?.removeAttribute('aria-describedby')
    shown = undefined
    definition.value = ''
  }

  const show = async (event: Event) => {
    const term = termOf(event)
    if (!term || term === shown) {
      return
    }
    hide()
    shown = term
    definition.value = term.dataset.definition ?? ''
    term.setAttribute('aria-describedby', TOOLTIP_ID)
    await nextTick()
    if (!tooltip.value || shown !== term) {
      return
    }
    const anchor = term.getClientRects()[0] ?? term.getBoundingClientRect()
    const { width, height } = tooltip.value.getBoundingClientRect()
    const left = Math.max(GAP, Math.min(anchor.left, document.documentElement.clientWidth - width - GAP))
    const above = anchor.top - height - GAP
    position.value = { left: `${left}px`, top: `${above < GAP ? anchor.bottom + GAP : above}px` }
  }

  const leave = (event: Event) => {
    if (termOf(event)) {
      hide()
    }
  }

  const hideOnEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      hide()
    }
  }

  onMounted(() => {
    document.addEventListener('mouseover', show)
    document.addEventListener('mouseout', leave)
    document.addEventListener('focusin', show)
    document.addEventListener('focusout', leave)
    document.addEventListener('click', hide)
    document.addEventListener('keydown', hideOnEscape)
    window.addEventListener('scroll', hide, { passive: true })
  })

  onBeforeUnmount(() => {
    document.removeEventListener('mouseover', show)
    document.removeEventListener('mouseout', leave)
    document.removeEventListener('focusin', show)
    document.removeEventListener('focusout', leave)
    document.removeEventListener('click', hide)
    document.removeEventListener('keydown', hideOnEscape)
    window.removeEventListener('scroll', hide)
  })

  return () =>
    definition.value
      ? h('div', { ref: tooltip, id: TOOLTIP_ID, role: 'tooltip', style: position.value }, definition.value)
      : null
})
