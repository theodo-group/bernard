import { deliverySlots } from '#contracts/core/slots/delivery.ts'
import { maintenanceSlots } from '#contracts/core/slots/maintenance.ts'
import type { PromptContext } from '#contracts/prompt/context.ts'
import { defineSlots, type ResolvedSlots } from '#contracts/prompt/slots.ts'

export const coreSlots = defineSlots({ ...deliverySlots, ...maintenanceSlots })

export type CoreContext = PromptContext<ResolvedSlots<typeof coreSlots>>
