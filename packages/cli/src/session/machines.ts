import { lanesOf } from '@bernard/contracts/pipeline/graph'
import { deliveryGraphs, type Pipeline } from '@bernard/contracts/pipeline/pipeline'
import type { Machines } from '@bernard/contracts/record/machines'
import { createFeatureMachine } from '@bernard/orchestrator/feature/feature'
import { toMermaid } from '@bernard/orchestrator/graph/mermaid'
import { createTicketMachine, graphState } from '@bernard/orchestrator/ticket/ticket'

export function machinesOf(pipeline: Pipeline): Machines {
  const machine = createFeatureMachine(pipeline)
  const graphs = deliveryGraphs(pipeline.delivery)
  const ticketMachine = createTicketMachine(pipeline, { graphs })
  return {
    feature: { mermaid: toMermaid(machine), definition: machine.definition },
    tickets: Object.fromEntries(
      Object.entries(graphs).map(([name, graph]) => {
        const state = graphState(ticketMachine, name)
        const lanes = lanesOf(graph)
        return [
          name,
          { mermaid: toMermaid(state), definition: state.definition, ...(Object.keys(lanes).length > 0 && { lanes }) },
        ]
      }),
    ),
  }
}
