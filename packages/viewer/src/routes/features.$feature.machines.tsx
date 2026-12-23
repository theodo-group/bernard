import { ActorId } from '@bernard/contracts/actor-id'
import { Card, Disclosure, ToggleButton, ToggleButtonGroup } from '@heroui/react'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { machinesQuery, snapshotsQuery } from '#viewer/src/api.ts'
import { Loading } from '#viewer/src/components/bernard/loading.tsx'
import { MermaidDiagram } from '#viewer/src/components/graph/mermaid.tsx'
import { useRun } from '#viewer/src/run/current-run.ts'
import { graphOf } from '#viewer/src/run/derive.ts'

export const Route = createFileRoute('/features/$feature/machines')({
  validateSearch: (search: Record<string, unknown>): { actor?: string } => ({
    actor: typeof search.actor === 'string' ? search.actor : undefined,
  }),
  component: MachinesPage,
})

const ACTIVE = 'classDef active fill:#FF7A45,stroke:#1F2A44,color:#1F2A44,font-weight:bold'

/**
 * The ids Mermaid gives an actor's active states, as the orchestrator's `toMermaid` names them: the innermost
 * state the diagram draws, for each active path.
 */
function activeIds(root: string, { paths, diagram }: { paths: string[]; diagram: string }): string[] {
  const ids = new Set<string>()
  for (const path of paths) {
    const parts = path.split('.')
    for (let depth = parts.length; depth > 0; depth -= 1) {
      const id = `${root}.${parts.slice(0, depth).join('.')}`.replace(/[^A-Za-z0-9]/g, '_')
      if (diagram.includes(` as ${id}`)) {
        ids.add(id)
        break
      }
    }
  }
  return [...ids]
}

const rootOf = (kind: 'feature' | 'ticket', graph: string | undefined) =>
  kind === 'feature' ? 'feature' : `ticket.${graph}`

/** The run's XState machines, the chosen actor's active states highlighted, and its raw snapshot. */
function MachinesPage() {
  const { id: runId, view, live } = useRun()
  const { actor = ActorId.machineIdOf(undefined) } = Route.useSearch()
  const navigate = Route.useNavigate()
  const machines = useQuery(machinesQuery(runId))
  const { data: snapshots } = useQuery(snapshotsQuery(runId, live))

  const actors = [ActorId.machineIdOf(undefined), ...view.tickets.map((t) => ActorId.machineIdOf(t.id))]
  const kind = actor === ActorId.machineIdOf(undefined) ? 'feature' : 'ticket'
  const ticket = view.tickets.find((t) => ActorId.machineIdOf(t.id) === actor)
  const graph = ticket && view.start?.pipeline && graphOf(view.start.pipeline.delivery, ticket)
  const machine = kind === 'feature' ? machines.data?.feature : graph && machines.data?.tickets[graph]
  const paths = view.actors[actor] ?? []
  const ids = machine ? activeIds(rootOf(kind, graph), { paths, diagram: machine.mermaid }) : []
  const diagram = machine && `${machine.mermaid}\n  ${ACTIVE}\n${ids.length ? `  class ${ids.join(',')} active\n` : ''}`
  const snapshot = snapshots?.[actor]

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_28rem]">
      <Card>
        <Card.Header>
          <Card.Title>Machine XState</Card.Title>
          <Card.Description>
            {paths.length ? `État actif : ${paths.join(', ')}` : 'Acteur pas encore démarré.'}
          </Card.Description>
        </Card.Header>
        <Card.Content className="flex flex-col gap-4">
          <ToggleButtonGroup
            aria-label="Acteur"
            disallowEmptySelection
            onSelectionChange={(keys) => {
              const picked = actors.find((a) => keys.has(a))
              if (picked) {
                navigate({ search: (previous) => ({ ...previous, actor: picked }) })
              }
            }}
            selectedKeys={[actor]}
            selectionMode="single"
            size="sm"
          >
            {actors.map((a, index) => (
              <ToggleButton className="font-mono" id={a} key={a}>
                {index > 0 && <ToggleButtonGroup.Separator />}
                {a}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          {machines.isPending && <Loading size="block" />}
          {machines.error && (
            <p className="text-muted italic">
              Machines indisponibles : ce run date d’avant leur trace, <code>machines.json</code>.
            </p>
          )}
          {diagram && <MermaidDiagram text={diagram} />}
        </Card.Content>
      </Card>
      <Card>
        <Card.Header>
          <Card.Title>Snapshot brut</Card.Title>
          <Card.Description>Le dernier état de l’acteur, tel que `bernard run` l’écrit.</Card.Description>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-xl bg-surface-secondary p-3 font-mono text-xs">
            {snapshot
              ? JSON.stringify(snapshot, null, 2)
              : 'Pas de snapshot pour cet acteur : seuls ses états actifs, dans la trace, sont connus.'}
          </pre>
          {machine && (
            <Disclosure>
              <Disclosure.Heading>
                <Disclosure.Trigger className="text-muted text-sm">
                  Définition XState de la machine
                  <Disclosure.Indicator />
                </Disclosure.Trigger>
              </Disclosure.Heading>
              <Disclosure.Content>
                <pre className="max-h-[60vh] overflow-auto rounded-xl bg-surface-secondary p-3 font-mono text-xs">
                  {JSON.stringify(machine.definition, null, 2)}
                </pre>
              </Disclosure.Content>
            </Disclosure>
          )}
        </Card.Content>
      </Card>
    </div>
  )
}
