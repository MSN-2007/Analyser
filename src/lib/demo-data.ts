import {
  applyCrossTeamDuplicateDetection,
  classifyTeamStatus,
  evaluateCommitSpikes,
  evaluateTemporalAndAntiBypass,
} from "./rules";
import { AuditConfig, AuditFlag, CommitMetric, TeamAuditResult } from "./types";

export const DEFAULT_EVENT_START_UTC = "2026-12-16T04:00:00.000Z";

export const DEFAULT_CONFIG: AuditConfig = {
  githubToken: "",
  eventStartTime: DEFAULT_EVENT_START_UTC,
  firstCommitMaxLines: 2500,
  subsequentMaxLines: 1200,
  strikesToFlag: 2,
  rollingWindowMinutes: 20,
  rollingWindowMaxLines: 2500,
};

function makeCommits(
  seed: string,
  counts: number[],
  startIso: string,
  author: string,
  intervalMinutes = 42
): CommitMetric[] {
  const baseMs = Date.parse(startIso);
  const messages = [
    "chore: initial Next.js + Tailwind scaffold",
    "docs: add team identity and problem statement to README.md",
    "feat: core API routes and data schema",
    "feat: dashboard UI and interactive filters",
    "feat: AI pipeline integration and streaming response",
    "fix: edge cases, error handling, and responsive layout",
    "chore: production polish and deployment config",
    "test: add unit tests and final demo script",
  ];

  return counts.map((sourceAdditions, idx) => {
    const commitTime = new Date(
      baseMs + (idx + 1) * intervalMinutes * 60 * 1000
    ).toISOString();
    const index = idx + 1;
    const sha =
      `${seed}${String(index).padStart(2, "0")}a9f4c2e8b1d073651234567890abcdef`.slice(
        0,
        40
      );
    return {
      index,
      sha,
      shortSha: sha.slice(0, 7),
      message: messages[idx % messages.length],
      author,
      date: commitTime,
      pushTimestamp: new Date(
        Date.parse(commitTime) + 45 * 1000
      ).toISOString(),
      pushBatchSize: 1,
      sourceAdditions,
      totalAdditions: sourceAdditions + (idx === 0 ? 480 : 35),
      totalDeletions: idx === 0 ? 0 : Math.floor(sourceAdditions * 0.14),
      filesChanged:
        idx === 0
          ? 14
          : Math.max(2, Math.min(18, Math.ceil(sourceAdditions / 95))),
      isSpike: false,
      isMassiveFirst: false,
      touchedFiles:
        index === 2
          ? ["README.md", "src/app/page.tsx"]
          : [
              `src/module_${index}.ts`,
              "src/app/page.tsx",
              "src/components/Panel.tsx",
            ],
    };
  });
}

function makeScriptedBypassCommits(
  seed: string,
  startIso: string,
  author: string
): CommitMetric[] {
  const baseMs = Date.parse(startIso);
  const pushIso = new Date(baseMs + 5 * 60 * 60 * 1000).toISOString();
  // Commit #1 (850 lines), Commit #2 (README), then 10 mechanical 680-715 line commits 12 seconds apart
  // Backdated 4 hours before the single bulk GitHub PushEvent!
  const sizes = [850, 22, 690, 710, 685, 705, 695, 715, 688, 702, 692, 708];
  const alphaFiles = [
    "src/app/page.tsx",
    "README.md",
    "src/a_auth/login.ts",
    "src/b_billing/ledger.ts",
    "src/c_charts/radar.tsx",
    "src/d_database/schema.ts",
    "src/e_engine/matcher.ts",
    "src/f_filters/query.ts",
    "src/g_gateway/proxy.ts",
    "src/h_hooks/useAudit.ts",
    "src/i_ingest/parser.ts",
    "src/j_jobs/worker.ts",
  ];

  return sizes.map((sourceAdditions, idx) => {
    const index = idx + 1;
    // Commit 1 & 2 normal, Commit 3..12 fired every 12 seconds!
    const offsetSec = index <= 2 ? index * 120 : 240 + (index - 2) * 12;
    const commitTime = new Date(baseMs + offsetSec * 1000).toISOString();
    const sha =
      `${seed}${String(index).padStart(2, "0")}b7e1c3d9a0f2468135790abcdef1234`.slice(
        0,
        40
      );

    return {
      index,
      sha,
      shortSha: sha.slice(0, 7),
      message:
        index === 1
          ? "init: project setup"
          : index === 2
            ? "docs: team identity README"
            : `feat: implement ${alphaFiles[idx].split("/")[1]}`,
      author,
      date: commitTime,
      pushTimestamp: index >= 3 ? pushIso : commitTime,
      pushBatchSize: index >= 3 ? 10 : 1,
      sourceAdditions,
      totalAdditions: sourceAdditions + 12,
      totalDeletions: 0,
      filesChanged: 3,
      isSpike: false,
      isMassiveFirst: false,
      touchedFiles: [alphaFiles[idx]],
    };
  });
}

function finalizeDemoTeam(team: TeamAuditResult): TeamAuditResult {
  const { updatedCommits, spikeCount, massiveCommit1, spikeFlag } =
    evaluateCommitSpikes(team.commits, DEFAULT_CONFIG);

  const { annotatedCommits, temporalFlags, temporalAnalysis } =
    evaluateTemporalAndAntiBypass(
      updatedCommits,
      DEFAULT_CONFIG,
      team.repoMetadata?.createdAt
    );

  const baseFlags = team.flags.filter(
    (f) =>
      f !== "MASSIVE_COMMIT_1" &&
      f !== "STRIKE_1_WARNING" &&
      f !== "FLAGGED_2_STRIKES"
  );
  const nextFlags: AuditFlag[] = [...baseFlags];
  if (massiveCommit1 && !nextFlags.includes("MASSIVE_COMMIT_1")) {
    nextFlags.push("MASSIVE_COMMIT_1");
  }
  if (spikeFlag && !nextFlags.includes(spikeFlag)) {
    nextFlags.push(spikeFlag);
  }
  for (const tf of temporalFlags) {
    if (!nextFlags.includes(tf)) nextFlags.push(tf);
  }

  return {
    ...team,
    commits: annotatedCommits,
    spikeCount,
    temporalAnalysis,
    flags: nextFlags,
    status: classifyTeamStatus(nextFlags, team.deployment),
  };
}

export function createDemoDataset(): TeamAuditResult[] {
  const eventStart = DEFAULT_EVENT_START_UTC;
  const auditedAt = "2026-12-16T14:55:00.000Z";
  const emptyTemp = {
    temporalAnomalyScore: 0,
    scriptedCommitSuspect: false,
    burstSequences: 0,
    minInterCommitSeconds: null,
    medianInterCommitSeconds: null,
    maxCommitsInSinglePush: 1,
    backdatedOrSpoofedCount: 0,
    sizeUniformityCv: null,
    alphabeticalRunLength: 0,
    maxRollingWindowLines: 0,
    rollingWindowMinutes: 20,
    summaryReasons: [],
  };

  const raw: TeamAuditResult[] = [
    {
      id: "demo-1",
      team_name: "NeuralPulse",
      ps_id: "PS-AI-01",
      repo_url: "https://github.com/neuralpulse-hack/triage-copilot",
      deployed_url: "https://neuralpulse-triage.vercel.app",
      status: "CLEAN",
      flags: [],
      repoMetadata: {
        owner: "neuralpulse-hack",
        repo: "triage-copilot",
        fullName: "neuralpulse-hack/triage-copilot",
        htmlUrl: "https://github.com/neuralpulse-hack/triage-copilot",
        createdAt: "2026-12-16T04:18:00.000Z",
        deltaFromEventMs: 18 * 60 * 1000,
        isFork: false,
        defaultBranch: "main",
        contributors: ["arjun-dev", "meera-ml", "rohan-ui"],
        initialCommitSha: "aa0101a9f4c2e8b1d073651234567890abcdef11",
      },
      commits: makeCommits(
        "aa01",
        [1420, 24, 480, 610, 520, 390, 210, 145],
        "2026-12-16T04:20:00.000Z",
        "arjun-dev"
      ),
      totalCommits: 8,
      spikeCount: 0,
      temporalAnalysis: emptyTemp,
      secondCommitProof: {
        checked: true,
        passed: true,
        matchedFile: "README.md",
        candidateFiles: ["README.md"],
        snippet:
          "# NeuralPulse\nProblem Statement: PS-AI-01\nReal-time clinical triage assistant built for Hack2026.",
        matchedTeamName: true,
        matchedPsId: true,
        reason: "Verified Team Name & PS_ID in README.md at Commit #2",
      },
      deployment: {
        url: "https://neuralpulse-triage.vercel.app",
        checkedAt: auditedAt,
        statusCode: 200,
        statusLabel: "200 OK",
        isLive: true,
        responseTimeMs: 184,
      },
      duplicateWith: [],
      auditedAt,
      override: { decision: "NONE", notes: "", updatedAt: null },
    },
    {
      id: "demo-2",
      team_name: "FinShield Ops",
      ps_id: "PS-FIN-02",
      repo_url: "https://github.com/finshield-team/fraud-radar",
      deployed_url: "https://finshield-radar.netlify.app",
      status: "WARNING",
      flags: ["STRIKE_1_WARNING"],
      repoMetadata: {
        owner: "finshield-team",
        repo: "fraud-radar",
        fullName: "finshield-team/fraud-radar",
        htmlUrl: "https://github.com/finshield-team/fraud-radar",
        createdAt: "2026-12-16T04:32:00.000Z",
        deltaFromEventMs: 32 * 60 * 1000,
        isFork: false,
        defaultBranch: "main",
        contributors: ["kabir-fintech", "sana-backend"],
        initialCommitSha: "bb0201a9f4c2e8b1d073651234567890abcdef22",
      },
      commits: makeCommits(
        "bb02",
        [1180, 18, 540, 1680, 410, 290],
        "2026-12-16T04:35:00.000Z",
        "kabir-fintech"
      ),
      totalCommits: 6,
      spikeCount: 1,
      temporalAnalysis: emptyTemp,
      secondCommitProof: {
        checked: true,
        passed: true,
        matchedFile: "README.md",
        candidateFiles: ["README.md"],
        snippet:
          "## FinShield Ops (PS-FIN-02)\nStreaming anomaly detection engine for UPI & card fraud.",
        matchedTeamName: true,
        matchedPsId: true,
        reason: "Verified Team Name & PS_ID in README.md at Commit #2",
      },
      deployment: {
        url: "https://finshield-radar.netlify.app",
        checkedAt: auditedAt,
        statusCode: 200,
        statusLabel: "200 OK",
        isLive: true,
        responseTimeMs: 241,
      },
      duplicateWith: [],
      auditedAt,
      override: { decision: "NONE", notes: "", updatedAt: null },
    },
    {
      id: "demo-3",
      team_name: "PhantomForkers",
      ps_id: "PS-AI-01",
      repo_url: "https://github.com/phantom-devs/awesome-rag-starter",
      deployed_url: "https://phantom-rag.onrender.com",
      status: "FLAGGED",
      flags: ["IS_FORK", "CREATED_BEFORE_EVENT"],
      repoMetadata: {
        owner: "phantom-devs",
        repo: "awesome-rag-starter",
        fullName: "phantom-devs/awesome-rag-starter",
        htmlUrl: "https://github.com/phantom-devs/awesome-rag-starter",
        createdAt: "2026-11-28T11:10:00.000Z",
        deltaFromEventMs:
          Date.parse("2026-11-28T11:10:00.000Z") - Date.parse(eventStart),
        isFork: true,
        defaultBranch: "main",
        contributors: ["upstream-author", "phantom99"],
        initialCommitSha: "cc0301a9f4c2e8b1d073651234567890abcdef33",
      },
      commits: makeCommits(
        "cc03",
        [2200, 30, 310, 190],
        "2026-11-28T11:15:00.000Z",
        "phantom99"
      ),
      totalCommits: 4,
      spikeCount: 0,
      temporalAnalysis: emptyTemp,
      secondCommitProof: {
        checked: true,
        passed: true,
        matchedFile: "README.md",
        candidateFiles: ["README.md"],
        snippet: "Team: PhantomForkers\nPS_ID: PS-AI-01",
        matchedTeamName: true,
        matchedPsId: true,
        reason: "Verified Team Name & PS_ID in README.md at Commit #2",
      },
      deployment: {
        url: "https://phantom-rag.onrender.com",
        checkedAt: auditedAt,
        statusCode: 200,
        statusLabel: "200 OK",
        isLive: true,
        responseTimeMs: 412,
      },
      duplicateWith: [],
      auditedAt,
      override: { decision: "NONE", notes: "", updatedAt: null },
    },
    {
      id: "demo-4",
      team_name: "BlitzDump",
      ps_id: "PS-HLT-03",
      repo_url: "https://github.com/blitzdump/mediscan-ai",
      deployed_url: "https://blitzdump-mediscan.vercel.app",
      status: "FLAGGED",
      flags: ["FLAGGED_2_STRIKES"],
      repoMetadata: {
        owner: "blitzdump",
        repo: "mediscan-ai",
        fullName: "blitzdump/mediscan-ai",
        htmlUrl: "https://github.com/blitzdump/mediscan-ai",
        createdAt: "2026-12-16T04:45:00.000Z",
        deltaFromEventMs: 45 * 60 * 1000,
        isFork: false,
        defaultBranch: "main",
        contributors: ["vikram-blitz"],
        initialCommitSha: "dd0401a9f4c2e8b1d073651234567890abcdef44",
      },
      commits: makeCommits(
        "dd04",
        [940, 22, 210, 1980, 160, 2450, 120],
        "2026-12-16T04:50:00.000Z",
        "vikram-blitz"
      ),
      totalCommits: 7,
      spikeCount: 2,
      temporalAnalysis: emptyTemp,
      secondCommitProof: {
        checked: true,
        passed: true,
        matchedFile: "README.md",
        candidateFiles: ["README.md"],
        snippet:
          "# BlitzDump\nTrack: PS-HLT-03 — Radiology report summarizer",
        matchedTeamName: true,
        matchedPsId: true,
        reason: "Verified Team Name & PS_ID in README.md at Commit #2",
      },
      deployment: {
        url: "https://blitzdump-mediscan.vercel.app",
        checkedAt: auditedAt,
        statusCode: 200,
        statusLabel: "200 OK",
        isLive: true,
        responseTimeMs: 155,
      },
      duplicateWith: [],
      auditedAt,
      override: { decision: "NONE", notes: "", updatedAt: null },
    },
    {
      id: "demo-5",
      team_name: "ScriptSlicers",
      ps_id: "PS-AI-01",
      repo_url: "https://github.com/script-slicers/auto-chunked-app",
      deployed_url: "https://script-slicers.vercel.app",
      status: "FLAGGED",
      flags: [],
      repoMetadata: {
        owner: "script-slicers",
        repo: "auto-chunked-app",
        fullName: "script-slicers/auto-chunked-app",
        htmlUrl: "https://github.com/script-slicers/auto-chunked-app",
        createdAt: "2026-12-16T04:20:00.000Z",
        deltaFromEventMs: 20 * 60 * 1000,
        isFork: false,
        defaultBranch: "main",
        contributors: ["rishi-script"],
        initialCommitSha: "ee0501a9f4c2e8b1d073651234567890abcdef55",
      },
      commits: makeScriptedBypassCommits(
        "ee05",
        "2026-12-16T04:25:00.000Z",
        "rishi-script"
      ),
      totalCommits: 12,
      spikeCount: 0,
      temporalAnalysis: emptyTemp,
      secondCommitProof: {
        checked: true,
        passed: true,
        matchedFile: "README.md",
        candidateFiles: ["README.md"],
        snippet:
          "# ScriptSlicers (PS-AI-01)\nAutonomous agent platform (every commit under 720 lines, bypassed single-commit limit).",
        matchedTeamName: true,
        matchedPsId: true,
        reason: "Verified Team Name & PS_ID in README.md at Commit #2",
      },
      deployment: {
        url: "https://script-slicers.vercel.app",
        checkedAt: auditedAt,
        statusCode: 200,
        statusLabel: "200 OK",
        isLive: true,
        responseTimeMs: 148,
      },
      duplicateWith: [],
      auditedAt,
      override: { decision: "NONE", notes: "", updatedAt: null },
    },
    {
      id: "demo-6",
      team_name: "ShadowClones",
      ps_id: "PS-FIN-02",
      repo_url: "https://github.com/shadow-clones/ledger-sync",
      deployed_url: "https://shadow-ledger.vercel.app",
      status: "FLAGGED",
      flags: ["DUPLICATE_REPO"],
      repoMetadata: {
        owner: "shadow-clones",
        repo: "ledger-sync",
        fullName: "shadow-clones/ledger-sync",
        htmlUrl: "https://github.com/shadow-clones/ledger-sync",
        createdAt: "2026-12-16T05:05:00.000Z",
        deltaFromEventMs: 65 * 60 * 1000,
        isFork: false,
        defaultBranch: "main",
        contributors: ["aman-x"],
        initialCommitSha: "999999a9f4c2e8b1d073651234567890abcdef99",
      },
      commits: makeCommits(
        "ff06",
        [980, 16, 420, 380, 270],
        "2026-12-16T05:10:00.000Z",
        "aman-x"
      ),
      totalCommits: 5,
      spikeCount: 0,
      temporalAnalysis: emptyTemp,
      secondCommitProof: {
        checked: true,
        passed: true,
        matchedFile: "README.md",
        candidateFiles: ["README.md"],
        snippet:
          "# ShadowClones — PS-FIN-02\nAutomated reconciliation engine.",
        matchedTeamName: true,
        matchedPsId: true,
        reason: "Verified Team Name & PS_ID in README.md at Commit #2",
      },
      deployment: {
        url: "https://shadow-ledger.vercel.app",
        checkedAt: auditedAt,
        statusCode: 200,
        statusLabel: "200 OK",
        isLive: true,
        responseTimeMs: 203,
      },
      duplicateWith: ["CopyCat Labs"],
      auditedAt,
      override: { decision: "NONE", notes: "", updatedAt: null },
    },
    {
      id: "demo-7",
      team_name: "CopyCat Labs",
      ps_id: "PS-FIN-02",
      repo_url: "https://github.com/copycat-labs/ledger-sync-v2",
      deployed_url: "https://copycat-ledger.vercel.app",
      status: "FLAGGED",
      flags: ["DUPLICATE_REPO"],
      repoMetadata: {
        owner: "copycat-labs",
        repo: "ledger-sync-v2",
        fullName: "copycat-labs/ledger-sync-v2",
        htmlUrl: "https://github.com/copycat-labs/ledger-sync-v2",
        createdAt: "2026-12-16T05:22:00.000Z",
        deltaFromEventMs: 82 * 60 * 1000,
        isFork: false,
        defaultBranch: "main",
        contributors: ["rohit-copy"],
        initialCommitSha: "999999a9f4c2e8b1d073651234567890abcdef99",
      },
      commits: makeCommits(
        "gg07",
        [980, 17, 425, 350, 210],
        "2026-12-16T05:25:00.000Z",
        "rohit-copy"
      ),
      totalCommits: 5,
      spikeCount: 0,
      temporalAnalysis: emptyTemp,
      secondCommitProof: {
        checked: true,
        passed: true,
        matchedFile: "README.md",
        candidateFiles: ["README.md"],
        snippet:
          "# CopyCat Labs | PS-FIN-02\nAutomated reconciliation engine.",
        matchedTeamName: true,
        matchedPsId: true,
        reason: "Verified Team Name & PS_ID in README.md at Commit #2",
      },
      deployment: {
        url: "https://copycat-ledger.vercel.app",
        checkedAt: auditedAt,
        statusCode: 200,
        statusLabel: "200 OK",
        isLive: true,
        responseTimeMs: 198,
      },
      duplicateWith: ["ShadowClones"],
      auditedAt,
      override: { decision: "NONE", notes: "", updatedAt: null },
    },
    {
      id: "demo-8",
      team_name: "BioSync Labs",
      ps_id: "PS-HLT-03",
      repo_url: "https://github.com/biosync-labs/vitals-stream",
      deployed_url: "https://biosync-vitals.fly.dev",
      status: "WARNING",
      flags: ["DEPLOYMENT_UNREACHABLE"],
      repoMetadata: {
        owner: "biosync-labs",
        repo: "vitals-stream",
        fullName: "biosync-labs/vitals-stream",
        htmlUrl: "https://github.com/biosync-labs/vitals-stream",
        createdAt: "2026-12-16T04:29:00.000Z",
        deltaFromEventMs: 29 * 60 * 1000,
        isFork: false,
        defaultBranch: "main",
        contributors: ["tanya-bio", "zain-iot"],
        initialCommitSha: "hh0801a9f4c2e8b1d073651234567890abcdef88",
      },
      commits: makeCommits(
        "hh08",
        [1310, 21, 510, 490, 620, 340],
        "2026-12-16T04:32:00.000Z",
        "tanya-bio"
      ),
      totalCommits: 6,
      spikeCount: 0,
      temporalAnalysis: emptyTemp,
      secondCommitProof: {
        checked: true,
        passed: true,
        matchedFile: "README.md",
        candidateFiles: ["README.md"],
        snippet:
          "Team: BioSync Labs\nChallenge: PS-HLT-03\nWearable telemetry dashboard.",
        matchedTeamName: true,
        matchedPsId: true,
        reason: "Verified Team Name & PS_ID in README.md at Commit #2",
      },
      deployment: {
        url: "https://biosync-vitals.fly.dev",
        checkedAt: auditedAt,
        statusCode: 502,
        statusLabel: "502 Bad Gateway",
        isLive: false,
        responseTimeMs: 1420,
        error: "Origin returned 502",
      },
      duplicateWith: [],
      auditedAt,
      override: { decision: "NONE", notes: "", updatedAt: null },
    },
    {
      id: "demo-9",
      team_name: "SkipDocs Crew",
      ps_id: "PS-EDU-04",
      repo_url: "https://github.com/skipdocs/quiz-forge",
      deployed_url: "https://quiz-forge.vercel.app",
      status: "FLAGGED",
      flags: ["INVALID_2ND_COMMIT"],
      repoMetadata: {
        owner: "skipdocs",
        repo: "quiz-forge",
        fullName: "skipdocs/quiz-forge",
        htmlUrl: "https://github.com/skipdocs/quiz-forge",
        createdAt: "2026-12-16T04:41:00.000Z",
        deltaFromEventMs: 41 * 60 * 1000,
        isFork: false,
        defaultBranch: "main",
        contributors: ["ishaan-q"],
        initialCommitSha: "ii0901a9f4c2e8b1d073651234567890abcdef09",
      },
      commits: makeCommits(
        "ii09",
        [890, 120, 430, 510, 290],
        "2026-12-16T04:44:00.000Z",
        "ishaan-q"
      ),
      totalCommits: 5,
      spikeCount: 0,
      temporalAnalysis: emptyTemp,
      secondCommitProof: {
        checked: true,
        passed: false,
        matchedFile: "README.md",
        candidateFiles: ["README.md"],
        snippet: "# Quiz Forge\nBuilt with Next.js and OpenAI.",
        matchedTeamName: false,
        matchedPsId: false,
        reason: "Checked README.md: missing Team Name and PS_ID",
      },
      deployment: {
        url: "https://quiz-forge.vercel.app",
        checkedAt: auditedAt,
        statusCode: 200,
        statusLabel: "200 OK",
        isLive: true,
        responseTimeMs: 171,
      },
      duplicateWith: [],
      auditedAt,
      override: { decision: "NONE", notes: "", updatedAt: null },
    },
    {
      id: "demo-10",
      team_name: "MegaScaffolders",
      ps_id: "PS-AI-01",
      repo_url: "https://github.com/megascaffold/agent-swarm",
      deployed_url: "https://megascaffold.vercel.app",
      status: "FLAGGED",
      flags: ["MASSIVE_COMMIT_1"],
      repoMetadata: {
        owner: "megascaffold",
        repo: "agent-swarm",
        fullName: "megascaffold/agent-swarm",
        htmlUrl: "https://github.com/megascaffold/agent-swarm",
        createdAt: "2026-12-16T04:15:00.000Z",
        deltaFromEventMs: 15 * 60 * 1000,
        isFork: false,
        defaultBranch: "main",
        contributors: ["kunal-ai", "priya-s"],
        initialCommitSha: "jj1001a9f4c2e8b1d073651234567890abcdef10",
      },
      commits: makeCommits(
        "jj10",
        [4320, 25, 310, 240],
        "2026-12-16T04:18:00.000Z",
        "kunal-ai"
      ),
      totalCommits: 4,
      spikeCount: 0,
      temporalAnalysis: emptyTemp,
      secondCommitProof: {
        checked: true,
        passed: true,
        matchedFile: "README.md",
        candidateFiles: ["README.md"],
        snippet:
          "# MegaScaffolders | PS-AI-01\nMulti-agent workflow orchestrator.",
        matchedTeamName: true,
        matchedPsId: true,
        reason: "Verified Team Name & PS_ID in README.md at Commit #2",
      },
      deployment: {
        url: "https://megascaffold.vercel.app",
        checkedAt: auditedAt,
        statusCode: 200,
        statusLabel: "200 OK",
        isLive: true,
        responseTimeMs: 192,
      },
      duplicateWith: [],
      auditedAt,
      override: { decision: "NONE", notes: "", updatedAt: null },
    },
    {
      id: "demo-11",
      team_name: "OneShotWonder",
      ps_id: "PS-EDU-04",
      repo_url: "https://github.com/oneshot-wonder/single-push",
      deployed_url: "",
      status: "FLAGGED",
      flags: ["LESS_THAN_2_COMMITS", "DEPLOYMENT_UNREACHABLE"],
      repoMetadata: {
        owner: "oneshot-wonder",
        repo: "single-push",
        fullName: "oneshot-wonder/single-push",
        htmlUrl: "https://github.com/oneshot-wonder/single-push",
        createdAt: "2026-12-16T13:50:00.000Z",
        deltaFromEventMs: (9 * 60 + 50) * 60 * 1000,
        isFork: false,
        defaultBranch: "main",
        contributors: ["lone-coder"],
        initialCommitSha: "kk1101a9f4c2e8b1d073651234567890abcdef11",
      },
      commits: makeCommits(
        "kk11",
        [1950],
        "2026-12-16T13:52:00.000Z",
        "lone-coder"
      ),
      totalCommits: 1,
      spikeCount: 0,
      temporalAnalysis: emptyTemp,
      secondCommitProof: {
        checked: true,
        passed: false,
        matchedFile: null,
        candidateFiles: [],
        snippet: null,
        matchedTeamName: false,
        matchedPsId: false,
        reason: "Only 1 commit(s) found; at least 2 required",
      },
      deployment: {
        url: "",
        checkedAt: auditedAt,
        statusCode: null,
        statusLabel: "No URL",
        isLive: false,
        responseTimeMs: null,
        error: "No deployed URL submitted",
      },
      duplicateWith: [],
      auditedAt,
      override: { decision: "NONE", notes: "", updatedAt: null },
    },
    {
      id: "demo-12",
      team_name: "VeloceAI",
      ps_id: "PS-AI-01",
      repo_url: "https://github.com/veloce-ai/voice-dispatch",
      deployed_url: "https://veloce-dispatch.vercel.app",
      status: "CLEAN",
      flags: [],
      repoMetadata: {
        owner: "veloce-ai",
        repo: "voice-dispatch",
        fullName: "veloce-ai/voice-dispatch",
        htmlUrl: "https://github.com/veloce-ai/voice-dispatch",
        createdAt: "2026-12-16T04:08:00.000Z",
        deltaFromEventMs: 8 * 60 * 1000,
        isFork: false,
        defaultBranch: "main",
        contributors: ["aditya-v", "shruti-r", "neil-k"],
        initialCommitSha: "ll1201a9f4c2e8b1d073651234567890abcdef12",
      },
      commits: makeCommits(
        "ll12",
        [1640, 28, 520, 680, 490, 740, 310, 190, 120],
        "2026-12-16T04:10:00.000Z",
        "aditya-v"
      ),
      totalCommits: 9,
      spikeCount: 0,
      temporalAnalysis: emptyTemp,
      secondCommitProof: {
        checked: true,
        passed: true,
        matchedFile: "README.md",
        candidateFiles: ["README.md"],
        snippet:
          "# VeloceAI\nProblem Statement: PS-AI-01\nLow-latency emergency voice dispatch.",
        matchedTeamName: true,
        matchedPsId: true,
        reason: "Verified Team Name & PS_ID in README.md at Commit #2",
      },
      deployment: {
        url: "https://veloce-dispatch.vercel.app",
        checkedAt: auditedAt,
        statusCode: 200,
        statusLabel: "200 OK",
        isLive: true,
        responseTimeMs: 142,
      },
      duplicateWith: [],
      auditedAt,
      override: { decision: "NONE", notes: "", updatedAt: null },
    },
    {
      id: "demo-13",
      team_name: "CareBridge",
      ps_id: "PS-HLT-03",
      repo_url: "https://github.com/carebridge-team/rx-verify",
      deployed_url: "https://carebridge-rx.vercel.app",
      status: "CLEAN",
      flags: [],
      repoMetadata: {
        owner: "carebridge-team",
        repo: "rx-verify",
        fullName: "carebridge-team/rx-verify",
        htmlUrl: "https://github.com/carebridge-team/rx-verify",
        createdAt: "2026-12-16T04:21:00.000Z",
        deltaFromEventMs: 21 * 60 * 1000,
        isFork: false,
        defaultBranch: "main",
        contributors: ["drishti-m", "farhan-dev"],
        initialCommitSha: "mm1301a9f4c2e8b1d073651234567890abcdef13",
      },
      commits: makeCommits(
        "mm13",
        [1290, 20, 410, 560, 430, 380, 220],
        "2026-12-16T04:24:00.000Z",
        "drishti-m"
      ),
      totalCommits: 7,
      spikeCount: 0,
      temporalAnalysis: emptyTemp,
      secondCommitProof: {
        checked: true,
        passed: true,
        matchedFile: "LICENSE",
        candidateFiles: ["LICENSE"],
        snippet:
          "Copyright (c) 2026 CareBridge — Problem Statement PS-HLT-03",
        matchedTeamName: true,
        matchedPsId: true,
        reason: "Verified Team Name & PS_ID in LICENSE at Commit #2",
      },
      deployment: {
        url: "https://carebridge-rx.vercel.app",
        checkedAt: auditedAt,
        statusCode: 200,
        statusLabel: "200 OK",
        isLive: true,
        responseTimeMs: 168,
      },
      duplicateWith: [],
      auditedAt,
      override: { decision: "NONE", notes: "", updatedAt: null },
    },
    {
      id: "demo-14",
      team_name: "QuantMint",
      ps_id: "PS-FIN-02",
      repo_url: "https://github.com/quantmint/treasury-guard",
      deployed_url: "https://quantmint-guard.vercel.app",
      status: "WARNING",
      flags: ["STRIKE_1_WARNING"],
      repoMetadata: {
        owner: "quantmint",
        repo: "treasury-guard",
        fullName: "quantmint/treasury-guard",
        htmlUrl: "https://github.com/quantmint/treasury-guard",
        createdAt: "2026-12-16T04:36:00.000Z",
        deltaFromEventMs: 36 * 60 * 1000,
        isFork: false,
        defaultBranch: "main",
        contributors: ["sid-quant", "ananya-fe"],
        initialCommitSha: "nn1401a9f4c2e8b1d073651234567890abcdef14",
      },
      commits: makeCommits(
        "nn14",
        [1720, 26, 490, 390, 1480, 280],
        "2026-12-16T04:40:00.000Z",
        "sid-quant"
      ),
      totalCommits: 6,
      spikeCount: 1,
      temporalAnalysis: emptyTemp,
      secondCommitProof: {
        checked: true,
        passed: true,
        matchedFile: "README.md",
        candidateFiles: ["README.md"],
        snippet:
          "# QuantMint\nPS_ID: PS-FIN-02\nSME cashflow forecasting & hedging simulator.",
        matchedTeamName: true,
        matchedPsId: true,
        reason: "Verified Team Name & PS_ID in README.md at Commit #2",
      },
      deployment: {
        url: "https://quantmint-guard.vercel.app",
        checkedAt: auditedAt,
        statusCode: 200,
        statusLabel: "200 OK",
        isLive: true,
        responseTimeMs: 215,
      },
      duplicateWith: [],
      auditedAt,
      override: { decision: "NONE", notes: "", updatedAt: null },
    },
    {
      id: "demo-15",
      team_name: "CampusCraft",
      ps_id: "PS-EDU-04",
      repo_url: "https://github.com/campuscraft-edu/study-graph",
      deployed_url: "https://campuscraft.vercel.app",
      status: "CLEAN",
      flags: [],
      repoMetadata: {
        owner: "campuscraft-edu",
        repo: "study-graph",
        fullName: "campuscraft-edu/study-graph",
        htmlUrl: "https://github.com/campuscraft-edu/study-graph",
        createdAt: "2026-12-16T04:12:00.000Z",
        deltaFromEventMs: 12 * 60 * 1000,
        isFork: false,
        defaultBranch: "main",
        contributors: ["nisha-c", "dev-patel"],
        initialCommitSha: "oo1501a9f4c2e8b1d073651234567890abcdef15",
      },
      commits: makeCommits(
        "oo15",
        [1850, 19, 640, 720, 480, 310, 250],
        "2026-12-16T04:15:00.000Z",
        "nisha-c"
      ),
      totalCommits: 7,
      spikeCount: 0,
      temporalAnalysis: emptyTemp,
      secondCommitProof: {
        checked: true,
        passed: true,
        matchedFile: "TEAM_INFO.md",
        candidateFiles: ["TEAM_INFO.md"],
        snippet: "Team Name: CampusCraft\nProblem Statement ID: PS-EDU-04",
        matchedTeamName: true,
        matchedPsId: true,
        reason: "Verified Team Name & PS_ID in TEAM_INFO.md at Commit #2",
      },
      deployment: {
        url: "https://campuscraft.vercel.app",
        checkedAt: auditedAt,
        statusCode: 200,
        statusLabel: "200 OK",
        isLive: true,
        responseTimeMs: 129,
      },
      duplicateWith: [],
      auditedAt,
      override: { decision: "NONE", notes: "", updatedAt: null },
    },
  ];

  return applyCrossTeamDuplicateDetection(raw.map(finalizeDemoTeam));
}
