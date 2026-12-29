export const HOSTILE = [
  ['a line break', '\n', ' ', '\\u000a'],
  ['an escape', '\u001b', '\\u001b', '\\u001b'],
  ['a control sequence introducer', '\u009b', '\\u009b', '\\u009b'],
  ['a right-to-left override', '‮', '\\u202e', '\\u202e'],
] as const
