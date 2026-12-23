export interface HarnessContext {
  name: string
  skillsDir: string
  subagentTool: string
  contextFile: string
}

/** The forge the pull requests open on, as far as a prompt needs to know it. */
export interface ForgeContext {
  /** The URL that shows an image of a branch in a description, absent on a forge with none known. */
  imageUrl?: string
  /** The characters past which the forge cuts a description, absent when it keeps a long one. */
  descriptionLimit?: number
}

export type SlotTree = { readonly [key: string]: string | SlotTree }

/**
 * What a prompt writes its text from, besides its params: the slots, filled by the project or left to their default,
 * the harness the session runs on, the forge, the project, and its folders.
 */
export interface PromptContext<S extends SlotTree = SlotTree> {
  slots: S
  harness: HarnessContext
  forge: ForgeContext
  project: { name: string; language: string }
  paths: { features: string; scratch: string }
}
