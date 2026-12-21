import { Button } from '@heroui/react'
import { type ErrorComponentProps, Link } from '@tanstack/react-router'
import { Bernard } from './bernard.tsx'

export function ErrorPage({ error }: ErrorComponentProps) {
  return (
    <div className="grid flex-1 place-items-center p-8 text-center" role="alert">
      <div className="rise flex max-w-md flex-col items-center gap-3">
        <Bernard className="size-44" mood="crying" />
        <h2 className="font-semibold text-xl tracking-tight">Cette page n’a pas pu s’afficher</h2>
        <p className="text-muted text-sm">L’erreur vient du viewer : les runs continuent.</p>
        <div className="flex items-center gap-4 pt-1">
          <Button onPress={() => window.location.reload()}>Recharger la page</Button>
          <Link className="text-sm underline underline-offset-4" to="/">
            Page d’accueil
          </Link>
        </div>
        <details className="pt-2 text-muted text-xs">
          <summary className="cursor-pointer">Détail de l’erreur</summary>
          <pre className="mt-2 whitespace-pre-wrap text-start font-mono">
            {error instanceof Error ? error.message : String(error)}
          </pre>
        </details>
      </div>
    </div>
  )
}
