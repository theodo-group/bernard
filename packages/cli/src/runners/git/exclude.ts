import { quote } from '#cli/runners/shell.ts'

export const RECORDS_EXCLUDE = '**/.pipeline/'

const EXCLUDE_FILE = ['exclude=$(git rev-parse --git-path info/exclude)', 'mkdir -p "$(dirname "$exclude")"']

export const excludeFromGit = (pattern: string) => [
  ...EXCLUDE_FILE,
  `grep -qxF ${quote(pattern)} "$exclude" 2>/dev/null || printf '%s\\n' ${quote(pattern)} >> "$exclude"`,
]

/** A script that adds the files in the array `files`, as paths anchored at the root, to git's `info/exclude`. */
export const excludeFilesFromGit = [
  ...EXCLUDE_FILE,
  // Warning: each line is a pattern: a name is escaped, and a line break in it, which no pattern can hold, becomes `?`.
  `printf '/%s\\0' "\${files[@]}" | tr '\\r\\n\\0' '??\\n' | sed -e 's/[[*\\]/\\\\&/g' -e 's/ $/\\\\ /' >> "$exclude"`,
]
