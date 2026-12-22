import type { TicketRef } from './trace.ts'

/** The toast of a done run: its tickets delivered, or a feature its upstream ended with no ticket. */
export function doneToast(tickets: TicketRef[]): { title: string; description: string } {
  return tickets.length === 0
    ? { title: 'Feature terminée', description: 'Aucun ticket à livrer.' }
    : { title: 'Feature livrée', description: 'Chaque ticket a sa pull request.' }
}
