/*
 * State nodes are assembled from the project's pipeline definition (ADR-0005), so their configs are
 * built as plain objects and handed to `createMachine` untyped. Guards and actions are
 * referenced by name and implemented once, in `step/implementations.ts`.
 */

export type NodeConfig = Record<string, unknown>
