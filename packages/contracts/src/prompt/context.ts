export interface HarnessContext {
  name: string
  skillsDir: string
  subagentTool: string
  contextFile: string
}

export type SlotTree = { readonly [key: string]: string | SlotTree }

/**
 * What a prompt writes its text from, besides its params: the slots, filled by the project or left to their default,
 * the harness the session runs on, the project, and its folders.
 */
export interface PromptContext<S extends SlotTree = SlotTree> {
  slots: S
  harness: HarnessContext
  project: { name: string; language: string }
  paths: { features: string; scratch: string }
}
