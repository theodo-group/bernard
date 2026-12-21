export interface HarnessContext {
  name: string
  skillsDir: string
  subagentTool: string
  contextFile: string
}

export type SlotTree = { readonly [key: string]: string | SlotTree }

export interface PromptContext<S extends SlotTree = SlotTree> {
  slots: S
  harness: HarnessContext
  project: { name: string; language: string }
  paths: { features: string; scratch: string }
}
