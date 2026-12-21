/** The one kind of Mermaid diagram the orchestrator draws (packages/orchestrator/src/mermaid.ts), and the build bundles. */
export const MERMAID_DIAGRAM = 'stateDiagram-v2'

// Warning: the viewer draws only the kind of diagram the orchestrator draws (MERMAID_DIAGRAM), so the build
// rewrites Mermaid's lazy imports of every other diagram type, layout engine and of KaTeX into a rejected promise. Mermaid
// then emits none of their chunks, over 4 MB of the build. Drawing another kind of diagram means allowing it here.
const MERMAID_UNUSED = /(Diagram|-definition|diagram-|elk-|cose-bilkent-|swimlanes-)[\w-]*\.mjs$|^katex$/

/**
 * The Vite plugin that drops the rest of Mermaid, for the viewer's page and the documentation site, which draws the same
 * diagrams in docs/pipeline.md. Typed by its shape: the viewer builds with Vite 8, VitePress with Vite 5.
 */
export function mermaidDiagramsOnly(diagram: string) {
  const used = new RegExp(`^\\./chunks/mermaid\\.core/${diagram}-`)
  return {
    name: 'mermaid-diagrams-only',
    apply: 'build' as const,
    transform(code: string, id: string) {
      if (!id.includes('/mermaid/dist/')) {
        return undefined
      }
      return code.replace(/import\("([^"]+)"\)/g, (call, target: string) =>
        MERMAID_UNUSED.test(target) && !used.test(target)
          ? `Promise.reject(new Error(${JSON.stringify(`the build does not bundle ${target}`)}))`
          : call,
      )
    },
    // Warning: the rewrite relies on where Mermaid keeps its diagrams. A build that bundles Mermaid fails unless it
    // bundles `diagram` and no other, so that a Mermaid release that moves them breaks the build, not the page.
    generateBundle(
      _: unknown,
      bundle: Record<string, { type: string; facadeModuleId?: string | null; moduleIds?: string[] }>,
    ) {
      const chunks = Object.values(bundle).filter((output) => output.type === 'chunk')
      if (!chunks.some((chunk) => chunk.moduleIds?.some((id) => id.includes('/mermaid/dist/')))) {
        return
      }
      const diagrams = chunks
        .map((output) => /\/mermaid\.core\/([^/]+\.mjs)$/.exec(output.facadeModuleId ?? '')?.[1] ?? '')
        .filter((file) => MERMAID_UNUSED.test(file))
      const [only] = diagrams
      if (diagrams.length !== 1 || !used.test(`./chunks/mermaid.core/${only}`)) {
        throw new Error(`Mermaid's diagrams moved: the build bundles [${diagrams.join(', ')}], not ${diagram} alone`)
      }
    },
  }
}
