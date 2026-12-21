import { RenderError } from '@bernard/render/templates'
import { describe, expect, it } from 'vitest'
import { addSyncHook, editedFile } from './sync-hook.ts'

const ours = {
  matcher: 'Edit|Write|MultiEdit|NotebookEdit',
  hooks: [
    {
      type: 'command',
      command:
        '[ -f "$CLAUDE_PROJECT_DIR/.claude/hooks/sync-factory.sh" ] || exit 0; sh "$CLAUDE_PROJECT_DIR/.claude/hooks/sync-factory.sh"',
      timeout: 60,
    },
  ],
}

const theirs = { matcher: 'Bash', hooks: [{ type: 'command', command: './lint.sh' }] }

describe('the sync hook in .claude/settings.json', () => {
  it('creates the settings of a project that has none', () => {
    expect(addSyncHook(undefined)).toEqual({ hooks: { PostToolUse: [ours] } })
  })

  it("keeps the project's other settings and hooks", () => {
    const existing = { permissions: { allow: ['Bash(ls)'] }, hooks: { PreToolUse: [theirs], PostToolUse: [theirs] } }
    expect(addSyncHook(existing)).toEqual({
      permissions: { allow: ['Bash(ls)'] },
      hooks: { PreToolUse: [theirs], PostToolUse: [theirs, ours] },
    })
  })

  it('adds the hook once, however many times it syncs', () => {
    expect(addSyncHook(addSyncHook(addSyncHook({ hooks: { PostToolUse: [theirs] } })))).toEqual({
      hooks: { PostToolUse: [theirs, ours] },
    })
  })

  it("moves the hook out of a group the project added its own hook to, and keeps the project's", () => {
    const shared = {
      matcher: 'Edit|Write|MultiEdit|NotebookEdit',
      hooks: [...ours.hooks, { type: 'command', command: './format.sh' }],
    }
    expect(addSyncHook({ hooks: { PostToolUse: [shared] } })).toEqual({
      hooks: {
        PostToolUse: [
          { matcher: 'Edit|Write|MultiEdit|NotebookEdit', hooks: [{ type: 'command', command: './format.sh' }] },
          ours,
        ],
      },
    })
  })

  it.each([
    ['settings that are not an object', []],
    ['hooks that are not an object', { hooks: 'none' }],
    ['a PostToolUse that is not an array', { hooks: { PostToolUse: {} } }],
  ])('refuses %s rather than overwrite them', (_, existing) => {
    expect(() => addSyncHook(existing)).toThrow(RenderError)
  })
})

describe('the file a PostToolUse payload names', () => {
  it("is an Edit's or a Write's file_path, with the session's directory", () => {
    expect(editedFile(JSON.stringify({ cwd: '/p', tool_input: { file_path: '/p/.factory/x.md' } }))).toEqual({
      path: '/p/.factory/x.md',
      cwd: '/p',
    })
  })

  it("is a NotebookEdit's notebook_path", () => {
    expect(editedFile(JSON.stringify({ tool_input: { notebook_path: 'n.ipynb' } }))).toEqual({
      path: 'n.ipynb',
      cwd: undefined,
    })
  })

  it.each([
    ['text that is not JSON', 'not json'],
    ['a payload without tool_input', '{}'],
    ['a tool_input without a path', '{"tool_input":{"command":"ls"}}'],
    ['an empty path', '{"tool_input":{"file_path":""}}'],
    ['a path that is not a string', '{"tool_input":{"file_path":42}}'],
  ])('is none for %s', (_, payload) => {
    expect(editedFile(payload)).toBeUndefined()
  })
})
