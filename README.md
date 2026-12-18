# Analyser — AI-Era Hackathon Integrity & Verification Platform

**Analyser** is a dark-mode Next.js web portal and API platform for auditing hackathon GitHub repositories and live deployments. Organizers can upload team and repository lists on `localhost`, monitor all repositories, a custom watchlist, or an individual repo, view dynamic Recharts graphs, and mark teams as cleared or disqualified in real time.

---

## Local Web Portal Features

1. **Upload & Ingest Team Lists (`localhost:3000`)**
   - Drag and drop `teams.csv` / `.tsv` / `.txt`, paste comma- or tab-separated rows directly from Google Sheets (`team_name, ps_id, repo_url, deployed_url`), add a single team via Quick-Add, import an exported `.json` file, or click **Load Demo Dataset (15 Sample Teams)**.
2. **Monitor All, a Specific Watchlist, or an Individual Repo**
   - **All Teams:** Click **Run All (N)** to audit every queued team across 5 concurrent workers with live streaming progress.
   - **Specific Watchlist:** Star individual rows or click **Watch Visible** to build a targeted Watchlist, filter by the **Watched** pill, and click **Watchlist (N)** to audit only those repos.
   - **Individual Repo:** Click any row's **Re-run** icon (or click **Inspect** / a risk chart bar) to audit or drill into one repository.
   - **Live Auto-Monitor:** Enable periodic polling (`30s`, `60s`, or `5m`) targeting either **Watched** repos or **All** repos while the portal is open.
3. **Dynamic Output & Interactive Graphs**
   - **Dashboard Telemetry (`AnalyticsCharts`):** Live **Status Breakdown** donut chart, **Health by Problem Statement (`PS_ID`)** stacked bar chart, and clickable **Temporal Risk Monitor** bar chart (toggleable between All Teams and Watched List).
   - **Forensic Timeline Drawer:** Clicking any team or risk bar opens a commit-by-commit source-line bar chart with a red dashed spike threshold line, burst-commit highlights, Commit #2 extracted identity snippet, and local author vs. GitHub server `PushEvent` timestamps.
4. **Dynamic Team Marking & Overrides**
   - Mark any team **Clean** (`Manually Cleared`), **Flagged / DQ** (`Confirmed Disqualified`), or **Reset** directly from the table row actions or with judge notes inside the Forensic Drawer. KPI cards, filters, charts, and exports update immediately while keeping automated flags intact.
5. **Dual Exports & Judge Print Sheets**
   - Export risk-sorted **CSV (`audit_results.csv`)**, machine-readable **JSON (`audit_results.json`)**, or print a **Judge Sheet** (`Flagged Teams Only` or `All Grouped by PS_ID`).

---

## Core Verification & Anti-Cheating Rules

1. **Repository Freshness & Authenticity**
   - Compares GitHub `created_at` against the configured `EVENT_START_TIME` (UTC) and flags `CREATED_BEFORE_EVENT` if older.
   - Checks `fork === true` and flags `IS_FORK`.
   - Detects duplicate `owner/repo` URLs or identical Commit #1 SHAs across teams (`DUPLICATE_REPO`).
   - Flags private, deleted, rate-limited, or invalid repository URLs (`REPO_INACCESSIBLE`).

2. **Mandatory Commit #2 Identity Proof**
   - Evaluates commits in chronological order (`Commit #1` oldest to `Commit #N` newest).
   - Requires at least 2 commits (`LESS_THAN_2_COMMITS`).
   - Inspects **Commit #2** for an added/modified/renamed documentation file (`README.md`, `LICENSE`, `LICENCE`, or `.md`/`.txt`) and verifies its content at Commit #2's SHA contains both normalized `team_name` and `ps_id` (`INVALID_2ND_COMMIT` if missing).

3. **AI-Adjusted Line Counts & Two-Strike Spike Detection**
   - Counts additions only in source files (`.py`, `.js`, `.ts`, `.tsx`, `.jsx`, `.java`, `.cpp`, `.c`, `.html`, `.css`, `.php`, `.go`, `.rs`, `.dart`, `.kt`, `.swift`), ignoring `node_modules/`, lockfiles (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, etc.), and `.json`/`.svg`/`.png`/`.lock` files.
   - **Commit #1 Allowance:** Configurable scaffolding threshold (default `2500` lines; `MASSIVE_COMMIT_1` if exceeded).
   - **Commit #2+ Spikes:** Commits adding more than `subsequentMaxLines` (default `1200` lines) count as spikes (`STRIKE_1_WARNING` at 1 spike; `FLAGGED_2_STRIKES` at `>= strikesToFlag`).

4. **Anti-Commit-Splitting Bypass Countermeasures**
   - **Inhuman Commit Cadence (`INHUMAN_COMMIT_CADENCE`):** Flags rapid-fire burst chains (`>= 3` consecutive Commit #2+ transitions within `<= 120s`, or median interval `<= 45s` across `>= 4` intervals).
   - **Server-Side Push Clustering (`SERVER_PUSH_CLUSTERING`):** Correlates local Git author timestamps with GitHub server `PushEvent` timestamps (`created_at`) and batch sizes (`payload.size`) to detect backdated commits and bulk `git push` dumps.
   - **Mechanical Chunking (`MECHANICAL_CHUNKING`):** Flags low-variance commit sizes (`CV < 0.18` across `>= 4` substantial Commit #2+ commits) or ascending alphabetical file additions across `>= 5` consecutive commits.
   - **Rolling-Window Velocity (`CUMULATIVE_VELOCITY_SPIKE`):** Flags cumulative source additions exceeding `rollingWindowMaxLines` (default `2500`) within `rollingWindowMinutes` (default `20` min) across `>= 2` commits.
   - Computes a **Temporal Anomaly Score (`0–100`)** and sets `Scripted-Commit Suspect`.

5. **Live Deployment Health Check**
   - Server-side `GET` check via `/api/health-check` (avoiding browser CORS, 8 s timeout) recording HTTP status code and response time (`DEPLOYMENT_UNREACHABLE` if down or non-`2xx/3xx`).

---

## Project Structure

```text
src/
├── app/
│   ├── api/
│   │   ├── audit/
│   │   │   ├── batch/route.ts    # NDJSON streaming batch auditor (5 concurrent workers)
│   │   │   └── single/route.ts   # Single-team audit & re-run endpoint
│   │   ├── health-check/route.ts # Server-side deployed URL health check
│   │   ├── rate-limit/route.ts   # Live GitHub REST API rate-limit status
│   │   └── state/route.ts        # Local JSON persistence (.data/analyser-state.json)
│   ├── globals.css               # Dark slate theme + @media print judge sheet styles
│   ├── layout.tsx                # Root metadata & dark layout
│   └── page.tsx                  # Main Analyser Control Room dashboard & auto-monitor loop
├── components/
│   ├── AnalyticsCharts.tsx       # Live Recharts donut, PS_ID stacked bar, & risk monitor
│   ├── AuditTable.tsx            # Filterable/sortable triage table, Watchlist, & Quick Mark
│   ├── BulkIngestionPanel.tsx    # CSV drag-drop, paste, quick-add, batch & live monitor controls
│   ├── ConfigDrawer.tsx          # Collapsible Event Rulebook & GitHub PAT config
│   ├── ForensicDrawer.tsx        # Slide-over Recharts timeline, Commit #2 snippet & overrides
│   ├── KpiCards.tsx              # Executive KPI summary cards
│   └── PrintJudgeSheet.tsx       # Print/PDF sheet (Flagged Only or Grouped by PS_ID)
└── lib/
    ├── __tests__/rules.test.ts   # Unit tests for rules, anti-bypass heuristics & CSV export
    ├── csv.ts                    # CSV/TSV parser & risk-prioritized CSV exporter
    ├── demo-data.ts              # 15-team demo dataset across 4 PS_IDs
    ├── format.ts                 # Flag metadata & UTC/delta formatters
    ├── github-auditor.ts         # GitHub REST API client, PushEvent mapper & concurrency pool
    ├── rules.ts                  # Pure verification & temporal anomaly evaluation functions
    └── types.ts                  # Shared TypeScript interfaces
```

---

## Running the Localhost Web Portal

### Prerequisites
- Node.js `>= 20` (tested on Node `v26.13.1`)
- npm

### Start on `http://localhost:3000` (or a custom port)

```bash
npm install
npm run dev
```

To run on a different local port (for example `4000`):

```bash
npx next dev -p 4000
```

Open [http://localhost:3000](http://localhost:3000) and click **Load Demo Dataset (15 Sample Teams)** or upload your own CSV to explore monitoring, live graphs, and dynamic marking immediately.

### Optional: GitHub Personal Access Token
Unauthenticated GitHub API requests are capped at `60 req/hr`. To unlock `5,000 req/hr` when monitoring larger team batches:
- Paste a GitHub PAT directly in the **Configurable Event Rulebook** bar in the web portal (stored in browser `localStorage`), **or**
- Copy `.env.example` to `.env.local` and set `GITHUB_TOKEN=ghp_...`.

### CSV / Google Sheets Input Format
Upload a `.csv` file or paste comma/tab-separated rows:

```csv
team_name,ps_id,repo_url,deployed_url
NeuralPulse,PS-AI-01,https://github.com/neuralpulse-hack/triage-copilot,https://neuralpulse-triage.vercel.app
```

---

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start local web portal (`http://localhost:3000`) |
| `npm run build` | Build production bundle |
| `npm run start` | Run production web portal |
| `npm test` | Compile `src/lib` via `tsconfig.test.json` and run `node --test` |
| `npx tsc --noEmit` | Run strict TypeScript typecheck |

If `npm run ...` reports that `node` is not recognized (some Windows shells launch npm scripts with `cmd.exe` without Node on `PATH`), run the same commands directly:

```bash
node ./node_modules/next/dist/bin/next dev
node ./node_modules/next/dist/bin/next build
node ./node_modules/next/dist/bin/next start
node ./node_modules/typescript/bin/tsc -p tsconfig.test.json && node --test .tmp-test-dist/__tests__/rules.test.js
```

---

## License

MIT — see [LICENSE](LICENSE).
