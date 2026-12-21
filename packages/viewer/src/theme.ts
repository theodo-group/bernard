import { useEffect, useState, useSyncExternalStore } from 'react'

export type Theme = 'system' | 'light' | 'dark'

const dark = matchMedia('(prefers-color-scheme: dark)')

function stored(): Theme {
  try {
    const theme = localStorage.getItem('theme')
    return theme === 'light' || theme === 'dark' ? theme : 'system'
  } catch {
    return 'system'
  }
}

const useSystemIsDark = () =>
  useSyncExternalStore(
    (onChange) => {
      dark.addEventListener('change', onChange)
      return () => dark.removeEventListener('change', onChange)
    },
    () => dark.matches,
  )

/**
 * The viewer's theme: the system's unless the viewer picked one, remembered in this browser. HeroUI reads it
 * from the root element's `dark` or `light` class and `data-theme`, which index.html sets before the first paint.
 */
export function useTheme(): { theme: Theme; resolved: 'light' | 'dark'; setTheme: (theme: Theme) => void } {
  const [theme, setTheme] = useState(stored)
  const systemIsDark = useSystemIsDark()
  const resolved = theme === 'system' ? (systemIsDark ? 'dark' : 'light') : theme
  useEffect(() => {
    const root = document.documentElement
    root.classList.remove('light', 'dark')
    root.classList.add(resolved)
    root.dataset.theme = resolved
    try {
      if (theme === 'system') {
        localStorage.removeItem('theme')
      } else {
        localStorage.setItem('theme', theme)
      }
    } catch {}
  }, [theme, resolved])
  return { theme, resolved, setTheme }
}

/** Whether the page is dark now, for what draws its own colors, such as Mermaid. */
export const useIsDark = () =>
  useSyncExternalStore(
    (onChange) => {
      const observer = new MutationObserver(onChange)
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
      return () => observer.disconnect()
    },
    () => document.documentElement.classList.contains('dark'),
  )
