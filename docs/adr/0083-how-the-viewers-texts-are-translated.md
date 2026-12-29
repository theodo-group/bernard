# How the viewer's texts are translated

Proposed · 2026-12-29

## Context

The viewer's texts are written in French and in English straight into its components, and nothing lists them. The viewer is to speak the reader's language, English and French to start with, English being the source: a text is written in English first and French is its translation. The question is who translates a text, where, and how the translation comes back to the repo. It sets the format of the catalogues every component depends on. The factory's agents add texts in tickets, with no access to an outside service, and the desktop viewer (#138, #69) would have to share the catalogues.

## Criteria

1. **Never out of step**: a text added in a pull request cannot ship untranslated without anyone knowing.
2. **Autonomous runs**: Bernard adds a text and its translations in one ticket, with no access to an outside service.
3. **Little to run**: no server, account or secret to maintain for a few hundred texts.
4. **Open to contributors**: someone who does not code can fix or add a language.

## Options

- **Texts in the components.** The current way. A text lives in one language, in the code: nothing lists them (1 🔴), nothing translates them (4 🔴). Nothing to run (3), and a run can write a text (2).
- **Catalogues in the repo, no platform.** One file per language, translated in the pull request by its author or an agent, reviewed there. A check in CI fails on a key missing from a language (1), a run does everything in one ticket (2), nothing is hosted (3). A translator needs Git (4 🟠).
- **Catalogues in the repo, with Weblate hosted.** The same files, edited in Weblate, which sends translations back through Git. A free plan exists for public libre projects, on application, and its GitHub App needs access to the repo. The files stay the source of truth, so CI still guards (1) and a run still needs no service (2). An account, an application and an App to maintain (3 🟠), and the easiest way in for a non-developer (4 🟢). How its pull requests pass our CI is to check.
- **Catalogues in the repo, with Weblate self-hosted.** The same, on our own server: free software, but a server to run, upgrade and back up (3 🔴).
- **Another platform, Crowdin or Tolgee.** The same idea in another tool, with terms for open-source projects to check. It meets what hosted Weblate meets, with no gain here (3 🟠).

## Comparison

| Option | 1. Never out of step | 2. Autonomous runs | 3. Little to run | 4. Open to contributors |
| --- | --- | --- | --- | --- |
| Texts in the components | 🔴 | 🟢 | 🟢 | 🔴 |
| Catalogues in the repo, no platform | 🟢 | 🟢 | 🟢 | 🟠 |
| Catalogues in the repo, Weblate hosted | 🟢 | 🟢 | 🟠 | 🟢 |
| Catalogues in the repo, Weblate self-hosted | 🟢 | 🟢 | 🔴 | 🟢 |
| Another platform | 🟢 | 🟢 | 🟠 | 🟢 |

🟢 meets · 🟠 partly, or at a cost · 🔴 fails · ⚪ not discussed

## Decision

Keep the catalogues in the repo, one per language, English first, and run no platform for now. It is the only option that scores well on the three criteria that bind today: a CI check keeps the languages in step, a run adds a text and its French in one ticket, and nothing is hosted. The cost is criterion 4: a translator needs Git, which two languages, translated by the team, do not yet make a problem.

The catalogues are written in a format a translation platform reads, so adopting one later changes nothing in the components. Hosted Weblate is the platform to adopt, and what would make us adopt it is either of: a third language, or a first translator outside the team who does not code. Creating its account, installing its App and applying for its free plan are then a human's work, in a ticket of their own.

## Consequences

- A text added in a pull request comes with its English and its French, or CI fails.
- The French of a text is written by the author of the change, a run included. It is reviewed in the pull request like any other line.
- A non-developer fixes a translation through a pull request until a platform is adopted. `CONTRIBUTING.md` says how.
- The desktop viewer can read the same catalogues.
- The library that reads the catalogues is chosen in the feature's plan, not here: the format keeps that choice open.
