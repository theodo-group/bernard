/** Pauses every animation while the tab is hidden: index.css stops them under the root's `data-hidden`. */
export function pauseMotionWhenHidden() {
  const root = document.documentElement
  const sync = () => {
    if (document.hidden) {
      root.dataset.hidden = ''
    } else {
      delete root.dataset.hidden
    }
  }
  sync()
  document.addEventListener('visibilitychange', sync)
}
