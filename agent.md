# agent.md — Engineering & Architecture Guide for AI Coding Agents

This file provides repository context, conventions, and verification rules for AI agents working in `HackAudit` (`c:/work/Analyser`).

---

## 1. Repository Overview

- **Product:** HackAudit — AI-Era Hackathon Integrity & Verification Platform.
- **Stack:** Next.js 15 App Router, React 19, TypeScript (`strict: true`), Tailwind CSS v4 (`@tailwindcss/postcss`), Lucide React, Recharts.
- **Persistence:** Zero external database. Client state is stored in `localStorage` (`hackaudit_teams_v1`, `hackaudit_config_v1`) and mirrored to `.data/repoguard-state.json` via `/api/state`.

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

## 3. Invariants & Do-Not-Break Rules

1. **Chronological Commit Ordering:** GitHub's `/commits` endpoint returns newest-first. `fetchAllCommitsChronological` reverses the list so `index === 1` is always Commit #1 (oldest) and `index === 2` is Commit #2.
2. **Source File Exclusions:** Lockfiles (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, etc.), `node_modules/`, and `.json`/`.svg`/`.png`/`.lock` files must never count toward `sourceAdditions`.
3. **Rulebook Live Re-evaluation:** When `AuditConfig` thresholds change in `ConfigDrawer`, `handleConfigChange` in `src/app/page.tsx` re-evaluates `evaluateCommitSpikes`, `evaluateTemporalAndAntiBypass`, and `CREATED_BEFORE_EVENT` on already-audited teams without re-hitting GitHub.
4. **Judge Overrides:** Automated `status` and `flags` must remain intact when an organizer sets `override.decision`; effective UI/export status is computed via `getEffectiveStatus(team)`.
5. **Dual-Format Exports:** `buildAuditCsv` (`src/lib/csv.ts`) and JSON export (`src/app/page.tsx`) must remain sorted by risk priority (`getRiskPriorityRank`) and `ps_id`.

---

## 4. Verification Checklist Before Committing

Run all checks after any code change:

```bash
npx tsc --noEmit
npm test
npm run build
```

- Tests live in `src/lib/__tests__/rules.test.ts` and are compiled via `tsconfig.test.json` into `.tmp-test-dist/` (gitignored) before running `node --test`.
- Do not commit `.next/`, `node_modules/`, `.data/`, `.tmp-test-dist/`, or `.env.local`.
