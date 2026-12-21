import { quote } from '#cli/runners/shell.ts'
import { CLIMB, type Meter } from './meter.ts'

const WINDOWS_TOTAL = `{ up[$1] = $2; bytes[$1] = $3 } END { for (p in up) { ${CLIMB}; if (q == root && p != root) sum += bytes[p] } printf "%.0f\\n", sum }`

const PROCESSES = `powershell.exe -NoProfile -NonInteractive -Command "Get-CimInstance Win32_Process | ForEach-Object { '{0} {1} {2}' -f \\$_.ProcessId, \\$_.ParentProcessId, \\$_.PrivatePageCount }"`

export const windowsPrivate: Meter = {
  method: 'windows-private',
  platform: 'windows',
  // Warning: off until a Windows machine validates it, so an attempt there has no figure. Git Bash's pids are not
  // Windows', and no process's environment can be read there: it counts the launch script's tree only.
  probe: 'false',
  reading: [
    'winroot=$(cat "/proc/$root/winpid")',
    'winskip=$(cat "/proc/$skip/winpid")',
    `${PROCESSES} | tr -d '\\r' | awk -v root="$winroot" -v skip="$winskip" ${quote(WINDOWS_TOTAL)}`,
  ].join('\n'),
}
