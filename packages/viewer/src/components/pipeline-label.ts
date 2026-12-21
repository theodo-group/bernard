/** What the pipeline stat shows: the pipeline a run ran, from its trace's run.pipeline; a dash until the trace has one. */
export const pipelineLabel = (name: string | undefined): string => name ?? '–'
