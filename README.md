# Analyser — AI-Era Hackathon Integrity & Verification Platform

**Analyser** is a dark-mode hackathon repository auditing and triage platform built with **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, and **Recharts**. It helps hackathon organizers verify that any number of participating teams built their projects from scratch during the event window—even when AI coding assistants (Cursor, Copilot, Lovable, v0) are allowed.

---

## Core Verification & Anti-Cheating Rules

1. **Repository Freshness & Authenticity**
   - Compares GitHub `created_at` against the configured `EVENT_START_TIME` (UTC) -> flags `CREATED_BEFORE_EVENT`.
   - Checks `fork === true` -> flags `IS_FORK`.
   - Detects duplicate `owner/repo` URLs or identical Commit #1 SHAs across teams -> flags `DUPLICATE_REPO`.
   - Flags private, deleted, or invalid repository URLs -> `REPO_INACCESSIBLE`.

2. **Mandatory Commit #2 Identity Proof**
   - Evaluates commits in chronological order (`Commit #1` oldest -> `Commit #N` newest).
   - Requires at least 2 commits (`LESS_THAN_2_COMMITS`).
   - Inspects **Commit #2** for an added/modified documentation file (`README.md`, `LICENSE`, `LICENCE`, or any `.md` / `.txt` file) and verifies its content at Commit #2's SHA contains both the team's `team_name` and `ps_id` (case-insensitive, ignoring spaces/special characters) -> flags `INVALID_2ND_COMMIT` if missing.

3. **AI-Adjusted Line Counts & Two-Strike Spike Detection**
   - Counts additions only in actual source files (`.py`, `.js`, `.ts`, `.tsx`, `.jsx`, `.java`, `.cpp`, `.c`, `.html`, `.css`, `.php`, `.go`, `.rs`, `.dart`, `.kt`, `.swift`), ignoring `node_modules/`, lockfiles (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, etc.), and `.json`/`.svg`/`.png`/`.lock` files.
   - **Commit #1 Allowance:** Configurable scaffolding threshold (default `2500` lines -> `MASSIVE_COMMIT_1`).
   - **Commit #2+ Spikes:** Commits adding more than `subsequentMaxLines` (default `1200` lines) count as spikes: `1` spike triggers `STRIKE_1_WARNING`, `2+` spikes trigger `FLAGGED_2_STRIKES`.

4. **Anti-Commit-Splitting Bypass Countermeasures**
   - **Inhuman Commit Cadence (`INHUMAN_COMMIT_CADENCE`):** Flags rapid-fire burst chains (`>= 4` consecutive commits within `<= 120s` each, or median Commit #2+ interval `<= 45s`).
   - **Server-Side Push Clustering (`SERVER_PUSH_CLUSTERING`):** Correlates local Git author timestamps with unforgeable GitHub `PushEvent` timestamps (`created_at`) and batch sizes (`payload.size`) to detect backdated commits and bulk `git push` dumps.
   - **Mechanical Chunking (`MECHANICAL_CHUNKING`):** Flags low-variance commit sizes (`CV < 0.18` across `>= 4` substantial commits) or strictly ascending alphabetical file additions (`>= 5` consecutive commits).
   - **Rolling-Window Velocity (`CUMULATIVE_VELOCITY_SPIKE`):** Flags cumulative source additions exceeding `rollingWindowMaxLines` (default `2500`) within `rollingWindowMinutes` (default `20` min) across `>= 2` commits.
   - Computes a **Temporal Anomaly Score (`0–100`)** and marks `Scripted-Commit Suspect`.

5. **Live Deployment Health Check**
   - Server-side check via `/api/health-check` (avoiding browser CORS) recording HTTP status code and response time (`DEPLOYMENT_UNREACHABLE` if down/non-2xx/3xx).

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
│   └── page.tsx                  # Main Analyser Control Room dashboard
├── components/
│   ├── AuditTable.tsx            # Filterable/sortable triage table + Scripted Suspect filter
│   ├── BulkIngestionPanel.tsx    # CSV drag-drop, Google Sheets paste, quick-add & batch runner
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

## Getting Started

### Prerequisites
- Node.js `>= 20` (tested on Node `v26.13.1`)
- npm

### Installation & Local Run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Click **Load Demo Dataset (15 Sample Teams)** to explore filtering, spike charts, temporal forensics, and exports immediately.

### Optional: GitHub Personal Access Token
Unauthenticated GitHub API requests are capped at `60 req/hr`. To unlock `5,000 req/hr` when auditing larger team batches:
- Paste a GitHub PAT directly in the **Configurable Event Rulebook** bar in the UI (stored in browser `localStorage`), **or**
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
| `npm run dev` | Start Next.js development server |
| `npm run build` | Build production bundle |
| `npm run start` | Run production server |
| `npm test` | Compile `src/lib` via `tsconfig.test.json` and run `node --test` |
| `npx tsc --noEmit` | Run strict TypeScript typecheck |

If `npm run ...` reports that `node` is not recognized (some Windows shells launch npm scripts with `cmd.exe`, which may not have Node on `PATH`), run the same commands directly:

```bash
node ./node_modules/next/dist/bin/next dev
node ./node_modules/next/dist/bin/next build
node ./node_modules/next/dist/bin/next start
node ./node_modules/typescript/bin/tsc -p tsconfig.test.json && node --test .tmp-test-dist/__tests__/rules.test.js
```

---

## License

MIT — see [LICENSE](LICENSE).
