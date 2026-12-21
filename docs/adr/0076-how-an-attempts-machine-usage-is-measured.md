# How an attempt's machine usage is measured

Accepted · 2026-12-18

## Context

An attempt's usage held its duration and what its harness reports: tokens, a cost, AI credits. Nothing said what it cost the machine it ran on. A team that runs several tickets at once on one Coder workspace host, or on a laptop with the local runner, cannot tell which step needs the memory, nor size a workspace from the records, nor see that a change of step made it heavier.

An attempt is a process tree: the launch script, the harness or command, and whatever they start, a test runner, a dev server, a build. Some of those leave the tree: a daemon, a process started with `setsid`, a server a test detaches. Others run beside it and are none of its business: the orchestrator, the other lanes and tickets on the same machine, the rest of the host. The runners are Linux workspaces on Coder, and the local runner on Linux, macOS and Windows with Git Bash.

## Criteria

1. **The attempt and only it**: its whole tree and the processes it detached count; the orchestrator, the other attempts and the rest of the machine do not.
2. **Comparable across attempts**: two figures in the digest mean the same thing, and a figure never mixes with one measured another way.
3. **Never changes the attempt**: a missing tool, a failing reading or an unknown platform leaves the result and exit code as they were, and gives no figure rather than 0.
4. **No privilege and no new dependency**: it runs in any workspace and on any laptop as the user, with what the system ships.
5. **Survives a stop or a crash**: an attempt that never ended still tells how much memory it held.

## Options

- **`ps` resident memory, summed over the tree.** Everywhere (4), but a page shared by several processes counts once per process, so a tree of node workers counts its shared runtime many times (2), and it misses the detached processes (1).
- **The cgroup of the attempt.** Exact on Linux for everything the attempt starts, detached or not (1, 2), but an attempt has no cgroup of its own unless one is created for it, which needs systemd or root in a workspace (4), and macOS and Windows have none.
- **`/usr/bin/time` around the command.** One line per attempt, with the maximum resident memory, but of the largest single process and not of the tree (1), with a different flag and unit on Linux (`-v`, kilobytes) and macOS (`-l`, bytes) (2), not installed in every image (4), and nothing is written when the attempt is stopped (5).
- **A sampler beside the command, with a meter per platform, and the shell's `times` for the CPU.** A background loop of the launch script reads, every two seconds, the memory of the launch script's tree plus every process whose environment holds the attempt's own variable, and keeps the highest sum in the step folder. The meter is chosen by a probe, as a supervisor is: the proportional set size of `/proc/<pid>/smaps_rollup` on Linux, which splits a shared page among the processes sharing it (2), `footprint` on macOS; none on Windows until a machine validates one. The method is part of the figure, so figures of two meters are never compared (2). It finds what it is told to find (1), runs as the user with what the system ships (4), swallows every failure of its own (3), and leaves its last peak in the step folder when the attempt is stopped (5). It misses a spike shorter than its interval, except on macOS, where `footprint` keeps each process's own peak. The CPU time is the children line of `times` once the command ended: it counts what the command waited for, not what it detached.

## Comparison

| Option | 1. Only the attempt | 2. Comparable | 3. Never changes it | 4. No privilege | 5. Stop or crash |
| --- | --- | --- | --- | --- | --- |
| `ps` resident memory | 🔴 | 🔴 | 🟢 | 🟢 | 🟠 |
| cgroup | 🟢 | 🟢 | 🟢 | 🔴 | 🟢 |
| `/usr/bin/time` | 🔴 | 🔴 | 🟠 | 🔴 | 🔴 |
| Sampler with a meter per platform | 🟢 | 🟢 | 🟢 | 🟢 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

A sampler beside the command, with a meter per platform chosen by a probe, and the shell's `times` for the CPU: it is the only option that finds the attempt's detached processes without privilege on every runner, and keeps its peak through a stop.

| Platform | Meter | Counts | Misses |
| --- | --- | --- | --- |
| Linux, Coder and local | proportional set size | the tree and the detached processes of the attempt, a shared page split among its sharers | a spike shorter than the interval |
| macOS, local | `footprint` | the tree and the detached processes, each process's own peak | memory a process releases between two readings of another |
| Windows, local | none yet | no figure | everything, until a machine validates a meter |

- **What is measured is the attempt, never the machine**: the orchestrator's own cost and the containers a step starts are left out.
- **The method travels with the figure**, with the runner and the platform, and figures are grouped by all three before they are compared.
- **A measure never changes an attempt**, and a figure that could not be read is absent, never 0.

## Consequences

- A record written before this decision holds no machine figure, and what shows the figures says so.
- A step that starts a container, such as a database, shows the memory of its client only.
- The CPU time leaves out a process the attempt detached, and the CPU time of a stopped attempt is absent.
- A new platform or a better meter adds a method: its figures start a group of their own instead of bending the history.
