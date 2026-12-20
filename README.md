# Orcanize

A lightweight, real-time team allocation grid. People on rows, two-week iterations on columns, colored project chips in each cell. Live multi-user editing — share the URL, anyone with the link can edit.

Not really a Gantt chart (no dependencies; consecutive weeks on the same project and milestone draw as one bar) — it's a capacity / allocation grid modeled on the kind of Google Sheet teams maintain to plan who's working on what each iteration.

## Features

- Multiple plans, each at its own slug-based URL (`/q4-big-orca-plan`)
- Recent plans on the home page; the × on a row removes that plan from this browser's list only (the plan itself isn't deleted, and opening it again brings it back), with an Undo toast to put it back
- Real-time sync across browsers via WebSockets (last-write-wins per update)
- People, projects, and DRI (lead) marking
- Add a whole team at once: paste a list of names (one per line, e.g. a spreadsheet column) into a person's name
- Project and milestone release dates, listed under each week's date like calendar events (a rocket marks a project release and ◆ a milestone release, shown as "◆ Milestone · Project"; a week with more than three shows the first two and folds the rest into "+N more"); a release turns amber when its scope forecast is at risk, or red with the forecast finish when it's late
- Two-week iterations with auto-computed working-week labels
- Collapse an iteration to a narrow column that summarizes each person's projects for it
- Duplicate an iteration: copies its goal, week notes and assignments to a new iteration at the end of the plan
- Add a past iteration: the ⋯ menu's **Add → Past iteration** adds an iteration before the first one
- People as rows or weeks as rows: swap the chart's orientation from the ⋯ menu
- Today: a toolbar button that scrolls the chart back to the iteration containing today, in either orientation (disabled when no iteration includes today)
- Dark mode
- Drag-and-drop or click-to-pick assignment, to a whole project or one of its milestones
- Project milestones with their own ship dates, synced from a GitHub epic's Batch sub-issues
- Project estimates in engineering-months, compared with what's planned
- Reorder projects by priority, by dragging or with the keyboard (arrow keys on the drag handle)
- Projects whose linked GitHub issue closed as completed are marked Done
- Quarter capacity planning: engineers, weeks, first-responder weeks and buffers give capacity vs. estimated demand, with a "show what fits" view
- Scope tracking for projects linked to GitHub issues: milestones, scope creep, and finish forecasts (optional; needs a GitHub token)
- Per-week notes (with markdown) and a goal for each iteration
- Undo (Ctrl/Cmd+Z) / redo (Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y) of this tab's own edits (not while typing in a field), keeping collaborators' changes, plus an Undo toast after removing a person, project, milestone, iteration or Quarter setup buffer, duplicating an iteration, adding a past iteration, descoping or restoring a project, clearing the chart, or removing a plan from Home's Recent plans
- Copy markdown: a stakeholder summary of the plan (capacity, quarter setup, committed, milestones and descoped projects, each project with its DRI)
- Download release calendar (.ics): project and milestone ship dates as all-day calendar events, each naming its project's DRI
- Download allocation (.csv): who works on what each week as a spreadsheet, one row per person and one column per week
- Start next quarter: a new plan with the same people, projects and quarter setup, an empty chart, and iterations starting the Monday after the current plan's last one ends
- Duplicate plan: a separate copy of the plan (same chart, week notes, projects and quarter setup; the password isn't copied), opened right away
- Delete plan…: delete the plan for everyone with the link after typing its URL slug to confirm; open tabs show Plan not found
- Change URL: rename the plan's slug; open tabs follow it to the new address
- Shareable project links: while a project is open, the address bar links to it (`/<plan>/p/<project-id>`)
- No accounts: anyone with the link can view and edit, unless the plan has an optional password

## Stack

- **Frontend:** Vite + React 18 + TypeScript + Tailwind v4
- **Backend:** Node 24 + Express + `ws` + better-sqlite3
- **Deployment:** Single Docker container (server serves both the API and the built frontend)

## Local development

```bash
npm install
npm run dev         # vite on :5173, server on :8787 (vite proxies /api and /ws)
```

Then open http://localhost:5173/.

The SQLite database lives at `./data/gantt.db` (override with `DATA_DIR=…`).

### Password-protected plans

Unlocking a password-protected plan gives the browser a signed token. The server signs tokens with `PLAN_TOKEN_SECRET` when it's set; otherwise it uses `${DATA_DIR}/.token-secret`, a random secret it creates on first start (mode 600) and reuses after that.

- Keep `.token-secret` with `gantt.db` when you back up or move `DATA_DIR`.
- Setting, changing or removing `PLAN_TOKEN_SECRET`, or losing `.token-secret` while `PLAN_TOKEN_SECRET` is unset (for example, by running without a persistent `DATA_DIR`), signs everyone out of protected plans: they have to enter the password again. The plans and their passwords are kept. While `PLAN_TOKEN_SECRET` is set, `.token-secret` isn't used.

## Production build

```bash
npm run build       # compiles TS, builds frontend into ./dist
npm start           # serves dist + API + WS on $PORT (default 8787)
```

## Tests

```bash
npm test                          # unit and server tests (node --test test/*.test.ts)

npx playwright install chromium   # once, before the first smoke test
npm run build                     # the smoke test runs against the built app
npm run test:e2e                  # Playwright smoke test (Chromium)
```

GitHub Actions (`.github/workflows/ci.yml`) runs the build, `npm test` and the smoke test on every push to `main` and on every pull request.

## Deploy to Fly.io

A `Dockerfile` and `fly.toml` are included. SQLite lives on a Fly volume mounted at `/data`.

`main` deploys automatically once CI passes: the `deploy` job in `.github/workflows/ci.yml` runs `flyctl deploy --remote-only` with the `FLY_API_TOKEN` repository secret. A run whose commit is no longer the latest on `main` skips the deploy, since the newer commit's run deploys instead. To set it up, add a Fly API token (`fly tokens create deploy`) as that secret. To set up the app, or to deploy by hand:

```bash
# 1. Install flyctl: https://fly.io/docs/flyctl/install/
fly auth signup        # or `fly auth login`

# 2. Create the app (edit `app` in fly.toml first if the name is taken).
fly apps create allocation-planner

# 3. Create the persistent volume in your primary region.
fly volumes create data --region ord --size 1

# 4. Deploy.
fly deploy
```

Cost: ~$2-3/month for a `shared-cpu-1x` 256MB machine + 1GB volume, kept warm for snappy WebSocket reconnects (`min_machines_running = 1` in `fly.toml`). Set it to `0` to scale to zero (sleeps when idle, wakes on first request — saves money but adds a cold-start delay).

## GitHub scope tracking

When a project's URL is a GitHub issue that the server can read, the project editor shows how its scope changed over time: work finished, new issues added after work started (scope creep), and when the remaining work should finish at none, the current, or double the creep rate. Only direct sub-issues with the GitHub issue type **Batch** appear as milestones under an epic or are synced as milestones. Other sub-issues remain counted as work outside milestones. A milestone's target is the ship date of the project's own milestone for that issue, or else the release date of a project linked to that milestone's issue.

History comes from GitHub's record of sub-issues being added, removed, closed, and reopened, so a newly linked issue shows its full history right away. Counting rules:

- Scope is measured in points: each issue's `Points` field on any GitHub project board it's on. An issue without a positive numeric `Points` value counts as 3.
- Only sub-issues without sub-issues of their own count, so parent issues aren't counted twice.
- Closed as completed counts as finished. Closed as not planned or duplicate, or removed, reduces scope instead.
- Work starts when the first issue is finished. New issues before that are planning, not creep. Splits and moves between milestones aren't creep either.

To turn it on, give the server a GitHub token:

| Variable | Purpose |
|---|---|
| `GITHUB_TOKEN` | Fine-grained personal access token with read-only **Issues** access to the repos you track, plus read access to the organization's **Projects** so issues' `Points` can be read. Without Projects access, scope still loads but every issue counts as 3 points, and the scope view shows a warning. Without a token, the feature is off. |
| `GITHUB_SCOPE_REPOS` | Optional comma-separated allowlist, e.g. `github/security-products-enablement`. Issues in other repos are ignored. |

Locally, put them in `.env` at the repo root (it's gitignored) and restart `npm run dev`. On Fly.io, use `fly secrets set GITHUB_TOKEN=… GITHUB_SCOPE_REPOS=…`.

The server only reads issues that the plan links to, using the plan's password check if it has one. Anyone who can open a plan can see the scope, including issue titles, for the issues it links to, so password-protect plans that link private issues. The last complete result per issue is cached in SQLite and refreshed in the background after 15 minutes; click "Updated … ago" to refresh now. A failed refresh keeps the last good data and says so.

To share an epic's scope, copy the address bar while the project is open. Selecting a milestone adds `?milestone=<issue number>`, so the link opens that milestone.

Dev builds also show fictional demo data for `acme-demo/invoice-exports` issue URLs, for working on the UI without a token.

## Data model

```ts
type State = {
  title: string;
  people: { id; name }[];
  projects: {
    id; name; color; driId; url?; releaseDate? /* YYYY-MM-DD */; estimateEM?; priority?; descoped?; notes?;
    milestones?: { id; name; releaseDate? /* YYYY-MM-DD */; url?; github?; goneFromGitHub? }[];
  }[];
  iterations: { id; startDate /* YYYY-MM-DD Monday */; goal? }[];
  assignments: { id; personId; weekId /* `${iterId}:0|1` */; projectId; milestoneId? }[];
  weekNotes?: Record<string, string> /* keyed by weekId */;
  quarter?: { engineers; weeksInQuarter; firstResponderWeeks; weeksPerEM; buffers: { id; label; pct; note? }[]; engineersNote? };
};
```

Reserved `projectId` sentinels (an assignment with one of these IDs is non-project
work and is excluded from per-project planned-EM totals):

- `__pto__` — vacation / time off
- `__fr__` — first-responder duty (capacity already deducts `quarter.firstResponderWeeks`)
- `__unavailable__` — person not on team that week

The server stores the full state per plan as JSON in a single SQLite row.

Release dates are the ship dates communicated to stakeholders, not dates inferred
from assignments or estimates. Set or clear them in the projects table or project
editor. Active projects' ship dates are listed under the matching week's date in
the week header, in either schedule orientation; a week with more than three folds
the rest into "+N more". A collapsed iteration lists both weeks' ship dates together
under its date range, and "+N more" applies to that combined list. Weeks include Monday through
Sunday, so weekend releases stay with that week. Dates outside the plan's
iterations remain in the projects table, markdown export and release calendar.

## Milestones

Add milestones in the project editor. For a project linked to a GitHub epic, the
epic's Batch sub-issues are added as milestones automatically when the editor loads
the epic's scope, and kept in sync: new ones are added, and names, URLs, and order
follow GitHub. Ship dates and assignments stay. A synced milestone that is no longer
on the epic is kept and shown crossed out so nothing is lost; remove it by hand.
A synced milestone still on the epic can't be removed in the editor; remove it from
the epic on GitHub. Once the project's URL is cleared or no longer a GitHub issue the
server can read, its synced milestones can be renamed and removed like any other.
Manually added milestones are never changed.
In the chart's picker, a project's milestones are listed under it; choose the
project itself for work that isn't tied to one milestone. Typing in the picker's
filter highlights the row Enter will pick. Hover an assignment and
click ◆ to move it to a different milestone. Dragging, moving, and extending an
assignment keep its milestone. A milestone's ship date is listed under its week's
date in the week header as "◆ Milestone · Project" (its tooltip reads "Project · Milestone"),
while a project's own ship date is marked with a rocket. It is the target for that milestone in the scope view.
Capacity and planned EM still count milestone work toward its project, once.

## License

MIT
