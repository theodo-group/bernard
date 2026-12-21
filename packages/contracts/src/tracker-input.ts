/**
 * Jira Cloud, over its REST API v3. Its site and credentials come from the environment, never from the overlay:
 * `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`, and `JIRA_PROJECT`, the key of the project the issues are in.
 */
export interface JiraTrackerInput {
  type: 'jira'
  /**
   * The status each tracker event moves an issue to, named exactly as the project's workflow names it. An event left
   * out moves nothing. `bernard run` refuses a status that no transition of the workflow leads to.
   */
  statuses: TrackerStatuses
  /**
   * Opt-in: when set, once the `tickets` step passes and before any ticket starts, `bernard run` creates one issue in
   * the project for each ticket that names no tracker issue. Default: none created.
   *
   * The issue's title is the ticket's title, or its id when it has none; its description is the ticket's file, as
   * it is, or empty when there is none. The file is looked up at the default of the `ticket.format` slot,
   * `<features>/<feature>/tickets/<ticket>-*.md`: a project that moves its ticket files gets empty descriptions; its parent is the feature's own issue when `bernard run` started from one,
   * else none. Each dependency of a ticket then becomes a link between the two issues, the dependency blocking the
   * dependent, when at least one of the two was created by this run.
   *
   * A create or a link the tracker refuses is reported, and the run goes on: the ticket has no issue, and
   * its links are skipped. The keys of the created issues are recorded, so that a resumed run creates nothing again,
   * except after a crash between a create and its record: the issue is then created twice.
   */
  create?: TrackerCreateInput | undefined
}

/**
 * GitHub issues, over its REST API and, for the project board, its GraphQL API. Its repository and credentials come
 * from the environment, never from the overlay: `GITHUB_TRACKER_REPO`, `owner/repo`, the repository of the issues;
 * `GITHUB_TRACKER_PROJECT`, `owner/number`, the Projects (v2) board the issues move on; `GH_TOKEN`, a token with the
 * `repo` and `project` scopes, else the one of `gh auth login`; and `GITHUB_API_URL`, for GitHub Enterprise.
 * Default: `https://api.github.com`.
 *
 * The key of an issue is its number, `331` or `#331`, and the feature started from it is named `issue-331`.
 */
export interface GithubTrackerInput {
  type: 'github'
  /**
   * The fields of the project board each tracker event sets on an issue, as the option each field takes, named exactly
   * as the board names them, such as `{ started: { Status: 'Dev team', 'Team progress': 'In progress' } }`. An event
   * left out moves nothing, and so does one with no field. `bernard run` refuses a field that the board lacks or that
   * is not a single select, and an option that the field lacks. The issue joins the board on its first move.
   */
  statuses: GithubTrackerStatuses
  /**
   * Opt-in: when set, once the `tickets` step passes and before any ticket starts, `bernard run` creates one issue in
   * the repository for each ticket that names no tracker issue, as a sub-issue of the feature's own issue when
   * `bernard run` started from one. Each dependency of a ticket becomes a _blocked by_ link between the two issues.
   * The created issues are not on the board until their first move. Default: none created.
   */
  create?: GithubTrackerCreateInput | undefined
}

/**
 * Asana tasks, over its REST API. Its project and credentials come from the environment, never from the overlay:
 * `ASANA_PROJECT`, the gid of the project the tasks are in; `ASANA_TOKEN`, a personal access token; and
 * `ASANA_API_URL`. Default: `https://app.asana.com/api/1.0`.
 *
 * The key of a task is its gid, `1201234567890123`, given as it is or as the URL of the task,
 * `https://app.asana.com/0/<project>/<task>` or `https://app.asana.com/1/<workspace>/project/<project>/task/<task>`,
 * and the feature started from it is named `task-1201234567890123`. `bernard run` only starts from, and moves, a
 * task of the `ASANA_PROJECT` project.
 */
export interface AsanaTrackerInput {
  type: 'asana'
  /**
   * What each tracker event sets on a task, in the `ASANA_PROJECT` project: its section, the option of its
   * single-select custom fields, and whether it is completed, all named exactly as the project names them, such as
   * `{ started: { section: 'In progress', fields: { Stage: 'Dev' }, completed: false } }`. An event left out moves
   * nothing; one that sets nothing is refused. `bernard run` refuses a section that the project lacks, a field that is
   * not on the project or not a single select, and an option that the field lacks. The task joins the project on its
   * first move. Its sections in other projects are left as they are.
   */
  statuses: AsanaTrackerStatuses
  /**
   * Opt-in: when set, once the `tickets` step passes and before any ticket starts, `bernard run` creates one task in
   * the project for each ticket that names no tracker issue, as a subtask of the feature's own task when `bernard run`
   * started from one. Each dependency of a ticket becomes a dependency between the two tasks, the dependent task
   * _blocked by_ the other. The created tasks are in no section until their first move. Default: none created.
   */
  create?: AsanaTrackerCreateInput | undefined
}

/** The tasks created for the tickets. A dependency is always a _blocked by_ dependency: there is no link type to set. */
interface AsanaTrackerCreateInput {
  /** The gids of the tags the created tasks get. Default: none. */
  tags?: string[] | undefined
  /** The gid or the email of the user the created tasks are assigned to. Default: none. */
  assignee?: string | undefined
}

/** What a tracker event sets on a task: at least one of its section, its fields or its completion. */
interface AsanaTrackerStatus {
  /** The section of the project the task moves to. */
  section?: string | undefined
  /** The option each single-select custom field takes, such as `{ Stage: 'Dev' }`. */
  fields?: Record<string, string> | undefined
  /** Whether the task is completed: `false` reopens it. */
  completed?: boolean | undefined
}

/** What each tracker event sets on a task. */
interface AsanaTrackerStatuses {
  /** A step of the ticket, or of the feature, runs. */
  started?: AsanaTrackerStatus
  /** The ticket, or the feature, waits at a gate on a human. */
  inReview?: AsanaTrackerStatus
  /** The ticket, or the feature, waits on answers to its open questions or on a retry. */
  blocked?: AsanaTrackerStatus
  /** The ticket is `DONE`, or the feature is: its tickets are delivered, and its `downstream` has ended. */
  done?: AsanaTrackerStatus
}

/** The issues created for the tickets. A dependency is always a _blocked by_ link: there is no link type to set. */
interface GithubTrackerCreateInput {
  /** The type of the created issues, named as the organization names it, such as `Task`. */
  issueType: string
}

/** The option of each field of the project board, per tracker event. */
interface GithubTrackerStatuses {
  /** A step of the ticket, or of the feature, runs. */
  started?: Record<string, string>
  /** The ticket, or the feature, waits at a gate on a human. */
  inReview?: Record<string, string>
  /** The ticket, or the feature, waits on answers to its open questions or on a retry. */
  blocked?: Record<string, string>
  /** The ticket is `DONE`, or the feature is: its tickets are delivered, and its `downstream` has ended. */
  done?: Record<string, string>
}

/** The issues created for the tickets, and their links. */
interface TrackerCreateInput {
  /** The type of the created issues, named as the project names it, such as `Task`. */
  issueType: string
  /** The type of the link a dependency makes, named as the project names it. Default: `'Blocks'`. */
  linkType?: string | undefined
}

/** A status of the project's workflow per tracker event. */
interface TrackerStatuses {
  /** A step of the ticket, or of the feature, runs. */
  started?: string
  /** The ticket, or the feature, waits at a gate on a human. */
  inReview?: string
  /** The ticket, or the feature, waits on answers to its open questions or on a retry. */
  blocked?: string
  /** The ticket is `DONE`, or the feature is: its tickets are delivered, and its `downstream` has ended. */
  done?: string
}
