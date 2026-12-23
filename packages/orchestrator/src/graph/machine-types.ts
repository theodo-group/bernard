/**
 * The `types` a `setup()` call infers its context, input and events from. XState only reads their
 * types: every field is optional, so an empty object of this type carries them without a cast.
 */
export type MachineTypes<Context, Input, Events, Output = unknown> = {
  context?: Context
  input?: Input
  events?: Events
  output?: Output
}
