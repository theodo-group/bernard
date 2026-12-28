import { useEffect, useState } from 'react'
import { Loading } from '#viewer/src/components/bernard/loading.tsx'
import { useIsDark } from '#viewer/src/theme.ts'

let renders = 0

/** A Mermaid diagram, drawn in the page's theme. Mermaid loads only once a diagram is shown. */
export function MermaidDiagram({ text }: { text: string }) {
  const dark = useIsDark()
  const [drawn, setDrawn] = useState<{ svg: string } | { error: string }>()

  useEffect(() => {
    let cancelled = false
    import('mermaid')
      .then(async ({ default: mermaid }) => {
        // Mermaid lays diagrams out with ELK by default, which the build leaves out (vite.config.ts): draw with dagre.
        mermaid.initialize({
          startOnLoad: false,
          theme: dark ? 'dark' : 'default',
          // Warning: Mermaid's dark edge labels, #ccc on #585858, fail the 4.5:1 of WCAG 1.4.3: their background is darkened.
          ...(dark && { themeVariables: { edgeLabelBackground: '#333333' } }),
          securityLevel: 'strict',
          layout: 'dagre',
        })
        renders += 1
        const { svg } = await mermaid.render(`mermaid-${renders}`, text)
        if (!cancelled) {
          setDrawn({ svg })
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setDrawn({ error: String(error) })
        }
      })
    return () => {
      cancelled = true
    }
  }, [text, dark])

  if (drawn === undefined) {
    return <Loading size="block" />
  }
  if ('error' in drawn) {
    return <p className="text-danger text-sm">{drawn.error}</p>
  }
  // Mermaid's own SVG: with `securityLevel: 'strict'`, it sanitizes the labels it draws.
  return <div className="diagram overflow-auto text-center" dangerouslySetInnerHTML={{ __html: drawn.svg }} />
}
