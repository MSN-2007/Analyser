# agent.md — Engineering and Architecture Guide for Analyser

`Analyser` (`c:/work/Analyser`) audits hackathon GitHub repositories and deployed URLs to flag pre-built projects, forks, duplicate repos, and commit-splitting scripts.

---

## 1. Repository Overview

- **Product:** Analyser (AI-Era Hackathon Integrity & Verification Platform).
- **Stack:** Next.js 15 App Router, React 19, TypeScript (`strict: true`), Tailwind CSS v4 (`@tailwindcss/postcss`), Lucide React, Recharts.
- **Persistence:** Zero external database. Client state is stored in `localStorage` (`analyser_teams_v1`, `analyser_config_v1`, with legacy `hackaudit_*` keys) and mirrored to `.data/analyser-state.json` via `/api/state`.
- **Team counts are dynamic.** Nothing in the logic, KPIs, table, or exports assumes a fixed roster. Every count is derived from the `teams` array (`teams.length`, `teams.filter(...)`, `flaggedOrPendingTeams`). The bundled demo is 15 teams across 4 PS_IDs purely for exploration; ingesting any number of teams `N` works the same way (see §8 for the real limits).

---

## 2. Architecture & Ownership Boundaries

- **Pure Rule Engine (`src/lib/rules.ts`):**
  - Keep all verification, filtering, scoring, and classification logic pure and framework-agnostic so it runs identically in API routes, client live-recalculation, and Node unit tests.
  - Key entrypoints:
    - `parseGitHubRepoUrl`
    - `isCountedSourceFile` & `countSourceAdditions`
    - `isDocumentationFile` & `matchCommit2IdentityContent`
    - `evaluateCommitSpikes`
    - `evaluateTemporalAndAntiBypass`
    - `classifyTeamStatus`, `getEffectiveStatus`, `getRiskPriorityRank`
    - `applyCrossTeamDuplicateDetection`
- **GitHub & Network I/O (`src/lib/github-auditor.ts`):**
  - Handles GitHub REST API requests (`/repos/{owner}/{repo}`, `/commits`, `/commits/{sha}`, `/contents/{path}`, `/contributors`, `/events`, `/rate_limit`) and server-side deployment checks (`checkDeploymentHealth`).
  - Batch execution uses `runWithConcurrency(..., 5, ...)` to prevent GitHub secondary rate-limit throttling.
  - Never expose `GITHUB_TOKEN` from `process.env` to client components; resolve it server-side via `resolveGitHubToken`.
- **API Routes (`src/app/api/`):**
  - `POST /api/audit/batch` streams `AuditStreamEvent` NDJSON lines (`start`, `progress`, `complete`, `error`) and runs `applyCrossTeamDuplicateDetection` across the full batch.
  - `POST /api/audit/single` audits a single team; callers must re-run `applyCrossTeamDuplicateDetection` across the client's team list after merging.
- **UI Components (`src/components/`):**
  - Keep the high-contrast dark slate palette (`#0f172a` canvas, `#1e293b` cards, `#334155` borders).
  - Preserve `.no-print` / `.print-only` separation in `src/app/globals.css`, `src/app/page.tsx`, and `src/components/PrintJudgeSheet.tsx`.

---

## 3. End-to-End Data Flow

1. **Ingestion:** Teams arrive by CSV/TSV file upload, pasted rows, single quick-add, JSON import/export, or the demo dataset. `parseTeamsCsvOrTsv` (`src/lib/csv.ts`) maps `team_name, ps_id, repo_url, deployed_url` (header optional; rows with <3 columns skipped; missing `ps_id` becomes `UNASSIGNED`; `id` is generated client-side as `team-<timestamp>-<n>-<rand>`).
2. **Client state:** `handleAddTeams` appends pending records and immediately runs `applyCrossTeamDuplicateDetection` so duplicates are flagged before any audit. Effects persist config+teams to `localStorage` and POST them to `/api/state` (debounced 500 ms). On boot, hydration prefers `localStorage` and falls back to `GET /api/state` (`.data/analyser-state.json`).
3. **Audit request:** Clicking "Run Audit on All" or "Re-run (N)" calls `POST /api/audit/batch` with `{ teams: TeamInput[], config: AuditConfig }`. The route opens an NDJSON stream and processes teams with 5 concurrent workers via `runWithConcurrency`.
4. **Per-team pipeline (`auditSingleTeam`):**
   - Parse repo URL (accepts `github.com/owner/repo`, optional protocol, optional `.git`).
   - Start the deployment HTTP check (8 s timeout) immediately, in parallel with GitHub calls.
   - `GET /repos/{owner}/{repo}` returns repo metadata; 404/403 becomes `REPO_INACCESSIBLE` (403 with 0 remaining is labelled as rate-limit; add a PAT).
   - Fetch `/contributors?per_page=10`, `/events?per_page=100` (maps `PushEvent.created_at` + `payload.size` to commit SHAs), and paginated `/commits?per_page=100` (max 5 pages) reversed to chronological order in parallel.
   - Fetch `/commits/{sha}` detail for the **first 120 commits** with 5-way concurrency; compute `sourceAdditions` (counted source files only) vs `totalAdditions`, `filesChanged`, `touchedFiles` (first 8), `pushTimestamp`/`pushBatchSize`.
   - Run `evaluateCommitSpikes` to check `MASSIVE_COMMIT_1` and `STRIKE_1_WARNING` / `FLAGGED_2_STRIKES`.
   - Run `evaluateTemporalAndAntiBypass` to compute the four scripted-commit flags plus `temporalAnalysis` (score 0–100, `scriptedCommitSuspect`, burst/backdating/CV/alphabetical/rolling-window metrics).
   - Verify Commit #2 proof: require ≥2 commits; inspect Commit #2's added/modified/renamed `.md`/`.txt`/`LICENSE`/`LICENCE`/`README.md` files, fetch content at that SHA, and require both normalized `team_name` and `ps_id` to appear (else `INVALID_2ND_COMMIT`; <2 commits sets `LESS_THAN_2_COMMITS`).
   - Add `CREATED_BEFORE_EVENT` (repo `created_at` before `eventStartTime`), `IS_FORK`, and `DEPLOYMENT_UNREACHABLE` when the deployment check fails.
   - Classify status via `classifyTeamStatus(flags, deployment)` as `FLAGGED`, `WARNING`, or `CLEAN`.
   - Any thrown error is converted into a `FLAGGED` result with `REPO_INACCESSIBLE` + `errorMessage` (never a rejected promise).
5. **Stream merge:** Each `progress` event replaces the matching team by `id`, preserves its `override`, and re-runs duplicate detection; the terminal `complete` event returns the full deduped result list (input order).
6. **Table and exports:** The table, KPIs, and forensic drawer read the merged array. Exports use effective status and risk rank, and print uses `PrintJudgeSheet` (`FLAGGED_ONLY` or `GROUPED_BY_PS`).

---

## 4. Invariants & Do-Not-Break Rules

1. **Chronological Commit Ordering:** GitHub's `/commits` endpoint returns newest-first. `fetchAllCommitsChronological` reverses the list so `index === 1` is always Commit #1 (oldest) and `index === 2` is Commit #2.
2. **Source File Exclusions:** Lockfiles (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, etc.), `node_modules/`, and `.json`/`.svg`/`.png`/`.lock` files must never count toward `sourceAdditions`.
3. **Rulebook Live Re-evaluation:** When `AuditConfig` thresholds change in `ConfigDrawer`, `handleConfigChange` in `src/app/page.tsx` re-evaluates `evaluateCommitSpikes`, `evaluateTemporalAndAntiBypass`, and `CREATED_BEFORE_EVENT` on already-audited teams without re-hitting GitHub.
4. **Judge Overrides:** Automated `status` and `flags` must remain intact when an organizer sets `override.decision`; effective UI/export status is computed via `getEffectiveStatus(team)`.
5. **Dual-Format Exports:** `buildAuditCsv` (`src/lib/csv.ts`) and JSON export (`src/app/page.tsx`) must remain sorted by risk priority (`getRiskPriorityRank`) and `ps_id`.

---

## 5. Using the Application (UI)

1. Install dependencies with `npm install`, start the development server with `npm run dev`, and open `http://localhost:3000` in your browser.
2. Add an optional PAT in the Configurable Event Rulebook bar (stored in browser `localStorage`) or set `GITHUB_TOKEN` in `.env.local` (copy `.env.example`). Unauthenticated GitHub is 60 req/hr; a PAT gives 5,000 req/hr.
3. Click **Load Demo Dataset (15 Sample Teams)** to explore filters, spike charts, forensic drawer, and exports.
4. For bulk ingestion, drop `teams.csv`/`.tsv`/`.txt` or paste comma/tab-separated rows with a `team_name, ps_id, repo_url, deployed_url` header, or use the Single Team Quick-Add tab. Clicking "Add Rows" appends pending teams and runs duplicate detection.
5. Click **Run All (N)** (or **Watchlist (N)** / **Re-run (N)** for pending/warning/flagged teams, or enable the **Live Monitor** interval `30s`/`60s`/`5m` for `Watched` or `All` teams). Toggle the row Watch star to track specific repos, use Quick Mark (`Clean` / `DQ` / `Reset`) inline or in the forensic drawer, and inspect live Recharts graphs in `AnalyticsCharts`.
6. Export JSON (full records + config + summary), CSV (24 columns, risk-prioritized), or a Print/PDF judge sheet (flagged only, or all grouped by PS_ID). JSON import accepts an array or `{ teams, config }` and re-runs duplicate detection.

---

## 6. Using the API from Another Agent

The server serves all endpoints from `http://localhost:3000` (or deployed origin). All routes are dynamic, JSON in/JSON out except batch (NDJSON).

- **`POST /api/audit/batch`** accepts body `{ teams: TeamInput[], config: AuditConfig }` and streams newline-delimited JSON where each line is an `AuditStreamEvent`:
  - `start { type:"start", completed:0, total:N }`
  - `progress { type:"progress", completed, total, result: TeamAuditResult, rateLimit }` (one per finished team, completion order)
  - `complete { type:"complete", completed, total, results: TeamAuditResult[], rateLimit }` (deduped, input order)
  - `error { type:"error", message }`

  The client-side equivalent (already implemented in `src/app/page.tsx` via `runBatchForSubset`) reads `res.body` with a `TextDecoder`, buffers partial lines, runs `JSON.parse` on each line, replaces teams by `id`, preserves `override`, re-runs `applyCrossTeamDuplicateDetection`, and applies `complete.results`.

- **`POST /api/audit/single`** accepts body `{ team: TeamInput, config }` and returns `{ result, rateLimit }`, or `400` if `team_name` or `repo_url` is missing and `500` on unexpected failure. The result has `duplicateWith: []` and no dedupe, so the caller must run `applyCrossTeamDuplicateDetection` over the full list.

- **`POST /api/rate-limit`** accepts body `{ githubToken? }` and returns `{ rateLimit: { limit, remaining, resetAt, authenticated } | null, error? }`.

- **`POST /api/health-check`** accepts body `{ url }` and returns `DeploymentCheck` (`statusCode`, `statusLabel`, `isLive`, `responseTimeMs`, `error`).

- **`GET` / `POST /api/state`**: GET returns `{ teams, config }` or `{ teams: null, config: null }` when no file exists; POST writes `{ config, teams }` to `.data/analyser-state.json` and returns `{ ok:true }` (write failures still return HTTP 200 with `{ ok:false }`).

Minimal batch smoke test:

```bash
curl -N -X POST http://localhost:3000/api/audit/batch \
  -H 'Content-Type: application/json' \
  -d '{
    "config": { "githubToken": "", "eventStartTime": "2026-12-16T04:00:00.000Z",
      "firstCommitMaxLines": 2500, "subsequentMaxLines": 1200,
      "strikesToFlag": 2, "rollingWindowMinutes": 20, "rollingWindowMaxLines": 2500 },
    "teams": [{ "id": "t1", "team_name": "NeuralPulse", "ps_id": "PS-AI-01",
      "repo_url": "https://github.com/owner/repo", "deployed_url": "https://example.vercel.app" }]
  }'
```

`config` must contain every `AuditConfig` key; `githubToken` may be empty (server falls back to `process.env.GITHUB_TOKEN`).

### Recommended External-Agent Workflow (API to Shared State to UI)

If an external agent wants to run an audit headless and let a human organizer inspect the results in the web UI:
1. **Start server:** `npm run dev` (or `npm run build && npm run start`).
2. **Check GitHub quota first:** `POST /api/rate-limit` with `{ "githubToken": "..." }` (ensure `remaining` covers `~(10 + avgCommitsInspected) * teamCount`).
3. **Run batch audit:** `POST /api/audit/batch` with `{ teams, config }` and parse the final `complete` NDJSON event's `results` array (which already has `applyCrossTeamDuplicateDetection` applied).
4. **Persist for UI (optional):** `POST /api/state` with `{ config, teams: results }` so opening `http://localhost:3000` in a browser with empty `localStorage` loads the audited roster from `.data/analyser-state.json`.
5. **Triage:** Filter `results` by `status === "FLAGGED"`, `temporalAnalysis.scriptedCommitSuspect === true`, or `status === "WARNING"`, and inspect `flags`, `secondCommitProof`, `deployment`, and `temporalAnalysis.summaryReasons`.

---

## 7. Data Model & Exports

- `TeamInput` = `{ id, team_name, ps_id, repo_url, deployed_url }`.
- `TeamAuditResult` adds: `status`, `flags`, `repoMetadata` (`createdAt`, `deltaFromEventMs`, `isFork`, `initialCommitSha`, `contributors`, `fullName`), `commits: CommitMetric[]`, `totalCommits` (full history length, may exceed `commits.length` because details are capped at 120), `spikeCount`, `temporalAnalysis`, `secondCommitProof` (`checked`, `passed`, `matchedFile`, `candidateFiles`, `snippet`, `matchedTeamName`, `matchedPsId`, `reason`), `deployment`, `duplicateWith`, `errorMessage?`, `auditedAt`, `override`, and optional `watched` (`boolean`).
- `CommitMetric` entries are 1-based chronological and include `sourceAdditions`, `totalAdditions`, `totalDeletions`, `filesChanged`, `touchedFiles`, `pushTimestamp`, `pushBatchSize`, `secondsSincePrev`, `isBurstCommit`, `isSpike`, and `isMassiveFirst`.
- `temporalAnalysis` stores score, suspect, bursts, min/median intervals, max commits in push, backdated count, size CV, alphabetical run, max rolling lines, and reasons.
- CSV export columns (24): Risk Priority, Effective Status, PS_ID, Team Name, Scripted-Commit Suspect, Temporal Anomaly Score, Automated Status, Override Decision, Judge Notes, Repo URL, Repo Created At (UTC), Is Fork, Total Commits, Code Spikes, Max Rolling Window Lines, Commit #2 Proof, Commit #2 File, Deployed URL, Deployment Status, Response Time (ms), Active Flags, Temporal Reasons, Duplicate With, Audited At. Sort order is risk rank, then temporal score desc, then PS_ID, then team name.
- JSON export wraps `{ platform:"Analyser", exportedAt, config, summary:{total,clean,warning,flagged,scriptedCommitSuspects}, teams }`, sorted by risk rank then PS_ID.

### Flag & Status Reference

Status precedence in `classifyTeamStatus` (`src/lib/rules.ts`):
- `FLAGGED`: any flag in `HARD_FLAGS` is present.
- `WARNING`: no hard flags, but `STRIKE_1_WARNING`, `DEPLOYMENT_UNREACHABLE`, or `!deployment.isLive`.
- `CLEAN`: no hard flags, no warning flags, and `deployment.isLive === true`.
- Organizer override (`getEffectiveStatus`): `MANUALLY_CLEARED` maps to `CLEAN`; `CONFIRMED_DISQUALIFIED` maps to `FLAGGED`; `NONE` uses automated `status`.

| Flag | Severity | Scripted? | Trigger Condition |
| --- | --- | --- | --- |
| `CREATED_BEFORE_EVENT` | `hard` | No | Repo `created_at < eventStartTime` |
| `IS_FORK` | `hard` | No | GitHub repo `fork === true` |
| `DUPLICATE_REPO` | `hard` | No | Normalized `owner/repo` or Commit #1 SHA shared across teams |
| `REPO_INACCESSIBLE` | `hard` | No | Invalid GitHub URL, 404/private, 403/rate-limit, or fetch exception |
| `LESS_THAN_2_COMMITS` | `hard` | No | Fewer than 2 chronological commits |
| `INVALID_2ND_COMMIT` | `hard` | No | Commit #2 lacked `.md`/`.txt`/`README.md`/`LICENSE`/`LICENCE` containing normalized `team_name` + `ps_id` |
| `MASSIVE_COMMIT_1` | `hard` | No | Commit #1 `sourceAdditions > firstCommitMaxLines` (default `2500`) |
| `FLAGGED_2_STRIKES` | `hard` | No | Commit #2+ spikes `>= strikesToFlag` (default `2`, each `> subsequentMaxLines` default `1200`) |
| `INHUMAN_COMMIT_CADENCE` | `hard` | Yes | `>= 3` consecutive Commit #2+ transitions `<= 120s` (4+ commit burst), or `>= 4` intervals with median `<= 45s` (`+30` score) |
| `SERVER_PUSH_CLUSTERING` | `hard` | Yes | `PushEvent` batch `>= 6` commits exceeding `subsequentMaxLines`, batch `>= 8`, or `>= 2` timestamp drifts (`+30` score) |
| `MECHANICAL_CHUNKING` | `hard` | Yes | `CV < 0.18` across `>= 4` substantial Commit #2+ (`>= 100` lines), or `>= 5` ascending alphabetical file additions (`+25` score) |
| `CUMULATIVE_VELOCITY_SPIKE` | `hard` | Yes | Commit #2+ sliding window `> rollingWindowMaxLines` (default `2500`) in `rollingWindowMinutes` (default `20`) across `>= 2` commits (`+25` score) |
| `STRIKE_1_WARNING` | `warning` | No | Exactly 1 Commit #2+ spike when `strikesToFlag > 1` |
| `DEPLOYMENT_UNREACHABLE` | `warning` | No | Missing URL, timeout (`8s`), connection error, or non-`2xx/3xx` HTTP response |

`scriptedCommitSuspect` is `true` when any `SCRIPTED_COMMIT_FLAGS` triggers or `temporalAnomalyScore >= 45` (capped at `100`).

---

## 8. Known Limits & Gotchas

- **Commit history cap:** `/commits` is paginated to 5 pages (≤500 commits); commit *details* are fetched for only the first 120 commits. `totalCommits` reflects full fetched history while `commits` may be shorter. Very active repos lose the earliest history and post-120 commit detail.
- **Rate limits:** 5 concurrent workers per audit; unauthenticated 60 req/hr, PAT 5,000/hr. Each team costs roughly 1 repo + up to 5 commit pages + 1 events + 1 contributors + up to 120 commit details + doc-content fetches. Large multi-team batches without a PAT will hit limits and produce `REPO_INACCESSIBLE`/403 results; the UI shows remaining quota via `/api/rate-limit`.
- **No caching/queue:** every Run re-hits GitHub. There is no server-side persistence of audit results beyond `.data/analyser-state.json` and browser `localStorage`; tabs/clients overwrite the same file (last write wins).
- **Token handling:** the PAT lives in `localStorage` and is sent in the request body to the server; `resolveGitHubToken` prefers the config token, then `process.env.GITHUB_TOKEN`. Never commit `.env.local`; treat browser profiles and shared machines as exposed.
- **Persistence quota:** `localStorage` writes are wrapped in try/catch and quota failures are silently ignored; use JSON export/import for backups of large rosters.
- **Empty/edge repos:** empty repo returns 409 from `/commits` (treated as no commits); 404/private/403 maps to `REPO_INACCESSIBLE`; invalid URLs short-circuit with `REPO_INACCESSIBLE`.
- **Deployment check:** single GET with redirect following and 8 s timeout; slow-but-live apps may time out and produce `DEPLOYMENT_UNREACHABLE`.
- **Config re-evaluation does not re-run dedupe** and does not recompute Commit #2 proof or deployment; it only re-runs spikes + temporal logic on cached data.

---

## 9. Verification Checklist Before Committing

Run all checks after any code change:

```bash
npx tsc --noEmit
npm test
npm run build
```

- Tests live in `src/lib/__tests__/rules.test.ts` and are compiled via `tsconfig.test.json` into `.tmp-test-dist/` (gitignored) before running `node --test`.
- Do not commit `.next/`, `node_modules/`, `.data/`, `.tmp-test-dist/`, or `.env.local`.

---

## 10. Agent Playbook (common tasks)

- **Change a threshold:** edit `DEFAULT_CONFIG` in `src/lib/demo-data.ts` and/or the `AuditConfig` fields in `ConfigDrawer`; behavior flows through `evaluateCommitSpikes` / `evaluateTemporalAndAntiBypass`, which take only the needed config fields (keep those signatures stable).
- **Add a flag:** add the string to `AuditFlag` in `src/lib/types.ts`, decide hard vs scripted (`HARD_FLAGS` / `SCRIPTED_COMMIT_FLAGS`), compute it in `rules.ts`, and update `README.md` + this file's flag table. Keep the rule pure and testable.
- **Add an ingestion column/format:** extend `parseTeamsCsvOrTsv` and `TeamInput`, then update `handleAddTeams`/imports and the CSV/JSON export columns together.
- **Add an endpoint:** follow the existing route shape (`dynamic = "force-dynamic"`, `NextResponse.json`, server-only token use), and update §6 of this file.
- **Debug an audit:** reproduce with `/api/audit/single`, inspect `errorMessage`, `secondCommitProof.reason`, `repoMetadata`, and `temporalAnalysis.summaryReasons`; check `/api/rate-limit` before assuming a code bug.
- **Large rosters:** prefer a PAT, batch in chunks, and persist via JSON export between runs; expect the 120-commit detail and 500-commit history caps to bound per-team work.
