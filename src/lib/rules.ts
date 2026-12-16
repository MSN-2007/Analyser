import {
  AuditConfig,
  AuditFlag,
  AuditStatus,
  CommitMetric,
  DeploymentCheck,
  HARD_FLAGS,
  SCRIPTED_COMMIT_FLAGS,
  TeamAuditResult,
  TemporalAnalysis,
} from "./types";

export const SOURCE_EXTENSIONS = new Set([
  ".py",
  ".js",
  ".ts",
  ".tsx",
  ".jsx",
  ".java",
  ".cpp",
  ".c",
  ".html",
  ".css",
  ".php",
  ".go",
  ".rs",
  ".dart",
  ".kt",
  ".swift",
]);

export const IGNORED_FILENAMES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lockb",
  "composer.lock",
  "cargo.lock",
  "gemfile.lock",
  "poetry.lock",
]);

export const IGNORED_EXTENSIONS = new Set([
  ".json",
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".lock",
  ".map",
]);

/**
 * Parses a GitHub repository URL into normalized owner and repo names.
 */
export function parseGitHubRepoUrl(
  rawUrl: string
): { owner: string; repo: string; fullName: string } | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const withProtocol = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const url = new URL(withProtocol);
    if (!/^(www\.)?github\.com$/i.test(url.hostname)) {
      return null;
    }

    const parts = url.pathname
      .replace(/^\/+|\/+$/g, "")
      .split("/")
      .filter(Boolean);
    if (parts.length < 2) return null;

    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, "");
    if (!owner || !repo) return null;

    return {
      owner,
      repo,
      fullName: `${owner.toLowerCase()}/${repo.toLowerCase()}`,
    };
  } catch {
    return null;
  }
}

/**
 * Determines whether a file path counts as actual source code for line-count auditing.
 */
export function isCountedSourceFile(filename: string): boolean {
  if (!filename) return false;
  const normalized = filename.replace(/\\/g, "/").toLowerCase();
  const segments = normalized.split("/");
  if (segments.includes("node_modules")) return false;

  const baseName = segments[segments.length - 1] ?? "";
  if (IGNORED_FILENAMES.has(baseName)) return false;

  const dotIdx = baseName.lastIndexOf(".");
  if (dotIdx === -1) return false;
  const ext = baseName.slice(dotIdx);

  if (IGNORED_EXTENSIONS.has(ext)) return false;
  return SOURCE_EXTENSIONS.has(ext);
}

/**
 * Checks whether a filename is an eligible documentation/identity file for Commit #2 verification.
 */
export function isDocumentationFile(filename: string): boolean {
  if (!filename) return false;
  const normalized = filename.replace(/\\/g, "/");
  const baseName = (normalized.split("/").pop() ?? "").toLowerCase();
  if (
    baseName === "readme.md" ||
    baseName === "license" ||
    baseName === "licence"
  ) {
    return true;
  }
  return baseName.endsWith(".md") || baseName.endsWith(".txt");
}

/**
 * Normalizes text for case-insensitive matching ignoring special characters and spaces.
 */
export function normalizeIdentityText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Verifies that a file's content contains both team_name and ps_id
 * (case-insensitive, ignoring spaces and special characters) and extracts a human-readable snippet.
 */
export function matchCommit2IdentityContent(
  content: string,
  teamName: string,
  psId: string
): {
  passed: boolean;
  matchedTeamName: boolean;
  matchedPsId: boolean;
  snippet: string;
} {
  const normContent = normalizeIdentityText(content);
  const normTeam = normalizeIdentityText(teamName);
  const normPs = normalizeIdentityText(psId);

  const matchedTeamName = normTeam.length > 0 && normContent.includes(normTeam);
  const matchedPsId = normPs.length > 0 && normContent.includes(normPs);
  const passed = matchedTeamName && matchedPsId;

  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0);

  const relevantLines = lines.filter((line) => {
    const normLine = normalizeIdentityText(line);
    return (
      (normTeam.length > 0 && normLine.includes(normTeam)) ||
      (normPs.length > 0 && normLine.includes(normPs))
    );
  });

  const snippetLines =
    relevantLines.length > 0 ? relevantLines.slice(0, 6) : lines.slice(0, 6);
  const snippet = snippetLines.join("\n").slice(0, 500);

  return {
    passed,
    matchedTeamName,
    matchedPsId,
    snippet,
  };
}

/**
 * Counts source code additions in a commit's changed files list.
 */
export function countSourceAdditions(
  files: Array<{ filename: string; additions?: number }>
): { sourceAdditions: number; totalAdditions: number } {
  let sourceAdditions = 0;
  let totalAdditions = 0;

  for (const file of files) {
    const adds = file.additions ?? 0;
    totalAdditions += adds;
    if (isCountedSourceFile(file.filename)) {
      sourceAdditions += adds;
    }
  }

  return { sourceAdditions, totalAdditions };
}

/**
 * Re-evaluates spike flags and overall status for a set of commit metrics under the given config.
 */
export function evaluateCommitSpikes(
  commits: CommitMetric[],
  config: Pick<
    AuditConfig,
    "firstCommitMaxLines" | "subsequentMaxLines" | "strikesToFlag"
  >
): {
  updatedCommits: CommitMetric[];
  spikeCount: number;
  massiveCommit1: boolean;
  spikeFlag: "STRIKE_1_WARNING" | "FLAGGED_2_STRIKES" | null;
} {
  let spikeCount = 0;
  let massiveCommit1 = false;

  const updatedCommits = commits.map((commit) => {
    if (commit.index === 1) {
      const isMassiveFirst =
        commit.sourceAdditions > config.firstCommitMaxLines;
      if (isMassiveFirst) massiveCommit1 = true;
      return {
        ...commit,
        isMassiveFirst,
        isSpike: false,
      };
    }

    const isSpike = commit.sourceAdditions > config.subsequentMaxLines;
    if (isSpike) spikeCount += 1;
    return {
      ...commit,
      isMassiveFirst: false,
      isSpike,
    };
  });

  let spikeFlag: "STRIKE_1_WARNING" | "FLAGGED_2_STRIKES" | null = null;
  if (spikeCount >= Math.max(1, config.strikesToFlag)) {
    spikeFlag = "FLAGGED_2_STRIKES";
  } else if (spikeCount >= 1) {
    spikeFlag = "STRIKE_1_WARNING";
  }

  return { updatedCommits, spikeCount, massiveCommit1, spikeFlag };
}

export function createEmptyTemporalAnalysis(
  rollingWindowMinutes = 20
): TemporalAnalysis {
  return {
    temporalAnomalyScore: 0,
    scriptedCommitSuspect: false,
    burstSequences: 0,
    minInterCommitSeconds: null,
    medianInterCommitSeconds: null,
    maxCommitsInSinglePush: 0,
    backdatedOrSpoofedCount: 0,
    sizeUniformityCv: null,
    alphabeticalRunLength: 0,
    maxRollingWindowLines: 0,
    rollingWindowMinutes,
    summaryReasons: [],
  };
}

/**
 * Detects automated commit-splitting bypass scripts via:
 * 1) Inhuman Commit Cadence (Burst Detection)
 * 2) Server-Side Push Clustering (Author timestamp vs PushEvent timestamp & batch size)
 * 3) Uniform / Mechanical Chunking (Low size CV & alphabetical file additions)
 * 4) Cumulative Velocity Spikes (Rolling time-window source line velocity)
 */
export function evaluateTemporalAndAntiBypass(
  commits: CommitMetric[],
  config: Pick<
    AuditConfig,
    "subsequentMaxLines" | "rollingWindowMinutes" | "rollingWindowMaxLines"
  >,
  repoCreatedAt?: string | null
): {
  annotatedCommits: CommitMetric[];
  temporalFlags: AuditFlag[];
  temporalAnalysis: TemporalAnalysis;
} {
  const windowMinutes = Math.max(1, config.rollingWindowMinutes || 20);
  const windowMaxLines = Math.max(100, config.rollingWindowMaxLines || 2500);

  if (commits.length === 0) {
    return {
      annotatedCommits: [],
      temporalFlags: [],
      temporalAnalysis: createEmptyTemporalAnalysis(windowMinutes),
    };
  }

  // 1. Inter-commit intervals & burst cadence (evaluating Commit #2+ transitions)
  const intervals: number[] = [];
  const annotatedCommits: CommitMetric[] = commits.map((c, idx) => {
    if (idx === 0) {
      return { ...c, secondsSincePrev: null, isBurstCommit: false };
    }
    const prevMs = Date.parse(commits[idx - 1].date);
    const currMs = Date.parse(c.date);
    const deltaSec =
      Number.isFinite(prevMs) && Number.isFinite(currMs)
        ? Math.max(0, Math.round((currMs - prevMs) / 1000))
        : null;
    if (idx >= 2 && deltaSec !== null) {
      intervals.push(deltaSec);
    }
    return {
      ...c,
      secondsSincePrev: deltaSec,
      isBurstCommit: false,
    };
  });

  // Mark consecutive fast intervals (<= 120s) starting from Commit #3 (idx >= 2)
  let currentBurstIndices: number[] = [];
  let burstSequences = 0;
  let maxBurstChain = 0;

  const flushBurst = () => {
    if (currentBurstIndices.length >= 3) {
      burstSequences += 1;
      maxBurstChain = Math.max(maxBurstChain, currentBurstIndices.length + 1);
      // Mark the commit before the first fast interval and all subsequent ones
      const firstIdx = currentBurstIndices[0] - 1;
      if (firstIdx >= 1) annotatedCommits[firstIdx].isBurstCommit = true;
      for (const idx of currentBurstIndices) {
        annotatedCommits[idx].isBurstCommit = true;
      }
    }
    currentBurstIndices = [];
  };

  for (let i = 2; i < annotatedCommits.length; i++) {
    const sec = annotatedCommits[i].secondsSincePrev;
    if (sec !== null && sec !== undefined && sec <= 120) {
      currentBurstIndices.push(i);
    } else {
      flushBurst();
    }
  }
  flushBurst();

  const sortedIntervals = [...intervals].sort((a, b) => a - b);
  const minInterCommitSeconds =
    sortedIntervals.length > 0 ? sortedIntervals[0] : null;
  const medianInterCommitSeconds =
    sortedIntervals.length > 0
      ? sortedIntervals[Math.floor(sortedIntervals.length / 2)]
      : null;

  const hasInhumanCadence =
    burstSequences >= 1 ||
    (intervals.length >= 4 &&
      medianInterCommitSeconds !== null &&
      medianInterCommitSeconds <= 45);

  // 2. Server-Side Push Clustering (GitHub PushEvents & Backdating detection)
  let maxCommitsInSinglePush = 0;
  let backdatedOrSpoofedCount = 0;
  const pushBatchSourceTotals = new Map<string, number>();
  const repoCreatedMs = repoCreatedAt ? Date.parse(repoCreatedAt) : NaN;

  for (const c of annotatedCommits) {
    if (c.pushBatchSize && c.pushBatchSize > maxCommitsInSinglePush) {
      maxCommitsInSinglePush = c.pushBatchSize;
    }
    if (c.pushTimestamp && c.index >= 2) {
      const key = c.pushTimestamp;
      pushBatchSourceTotals.set(
        key,
        (pushBatchSourceTotals.get(key) ?? 0) + c.sourceAdditions
      );
      const authorMs = Date.parse(c.date);
      const pushMs = Date.parse(c.pushTimestamp);
      if (Number.isFinite(authorMs) && Number.isFinite(pushMs)) {
        // Author timestamp >2h older than server PushEvent, or >5m ahead of server push
        if (pushMs - authorMs > 2 * 3600 * 1000 || authorMs - pushMs > 5 * 60 * 1000) {
          backdatedOrSpoofedCount += 1;
        }
      }
    }
    if (Number.isFinite(repoCreatedMs)) {
      const authorMs = Date.parse(c.date);
      if (Number.isFinite(authorMs) && repoCreatedMs - authorMs > 5 * 60 * 1000) {
        backdatedOrSpoofedCount += 1;
      }
    }
  }

  let hasBulkPushDump = false;
  for (const [, batchLines] of pushBatchSourceTotals) {
    if (
      maxCommitsInSinglePush >= 6 &&
      batchLines > config.subsequentMaxLines
    ) {
      hasBulkPushDump = true;
      break;
    }
  }
  const hasServerPushClustering =
    hasBulkPushDump ||
    maxCommitsInSinglePush >= 8 ||
    backdatedOrSpoofedCount >= 2;

  // 3. Uniform / Mechanical Chunking (low variance sizes OR alphabetical file additions)
  const subsequentSubstantial = annotatedCommits.filter(
    (c) => c.index >= 2 && c.sourceAdditions >= 100
  );
  let sizeUniformityCv: number | null = null;
  if (subsequentSubstantial.length >= 4) {
    const sizes = subsequentSubstantial.map((c) => c.sourceAdditions);
    const mean = sizes.reduce((a, b) => a + b, 0) / sizes.length;
    if (mean > 0) {
      const variance =
        sizes.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) /
        sizes.length;
      sizeUniformityCv = Number((Math.sqrt(variance) / mean).toFixed(3));
    }
  }

  // Alphabetical file-order run across Commit #3+ substantial commits
  let alphabeticalRunLength = 0;
  let currentAlphaRun = 0;
  let prevPrimaryFile = "";
  for (const c of annotatedCommits) {
    if (c.index <= 2 || c.sourceAdditions < 60 || c.touchedFiles.length === 0) {
      continue;
    }
    const sortedTouched = [...c.touchedFiles].sort((a, b) =>
      a.localeCompare(b)
    );
    const primaryFile = sortedTouched[0].toLowerCase();
    if (prevPrimaryFile && primaryFile > prevPrimaryFile) {
      currentAlphaRun += 1;
    } else {
      currentAlphaRun = 1;
    }
    prevPrimaryFile = primaryFile;
    alphabeticalRunLength = Math.max(alphabeticalRunLength, currentAlphaRun);
  }

  const hasUniformChunking =
    sizeUniformityCv !== null &&
    sizeUniformityCv < 0.18 &&
    subsequentSubstantial.length >= 4;
  const hasAlphabeticalChunking = alphabeticalRunLength >= 5;
  const hasMechanicalChunking = hasUniformChunking || hasAlphabeticalChunking;

  // 4. Cumulative Velocity Spikes (sliding window over Commit #2+)
  const commit2Plus = annotatedCommits
    .filter((c) => c.index >= 2 && Number.isFinite(Date.parse(c.date)))
    .map((c) => ({ ms: Date.parse(c.date), lines: c.sourceAdditions }));

  let maxRollingWindowLines = 0;
  let maxWindowCommitCount = 0;
  const windowMs = windowMinutes * 60 * 1000;

  let left = 0;
  let runningLines = 0;
  for (let right = 0; right < commit2Plus.length; right++) {
    runningLines += commit2Plus[right].lines;
    while (commit2Plus[right].ms - commit2Plus[left].ms > windowMs) {
      runningLines -= commit2Plus[left].lines;
      left += 1;
    }
    const countInWindow = right - left + 1;
    if (runningLines > maxRollingWindowLines) {
      maxRollingWindowLines = runningLines;
      maxWindowCommitCount = countInWindow;
    }
  }

  const hasCumulativeVelocitySpike =
    maxRollingWindowLines > windowMaxLines && maxWindowCommitCount >= 2;

  // Compute flags, reasons, and Temporal Anomaly Score (0-100)
  const temporalFlags: AuditFlag[] = [];
  const summaryReasons: string[] = [];
  let score = 0;

  if (hasInhumanCadence) {
    temporalFlags.push("INHUMAN_COMMIT_CADENCE");
    score += 30;
    summaryReasons.push(
      `Rapid burst cadence (${maxBurstChain || intervals.length} commits, median interval ${medianInterCommitSeconds ?? 0}s)`
    );
  } else if (minInterCommitSeconds !== null && minInterCommitSeconds <= 30 && intervals.length >= 2) {
    score += 10;
  }

  if (hasServerPushClustering) {
    temporalFlags.push("SERVER_PUSH_CLUSTERING");
    score += 30;
    if (backdatedOrSpoofedCount >= 2) {
      summaryReasons.push(
        `${backdatedOrSpoofedCount} commit(s) show local author vs. GitHub PushEvent timestamp drift/backdating`
      );
    }
    if (maxCommitsInSinglePush >= 6) {
      summaryReasons.push(
        `Single GitHub PushEvent delivered ${maxCommitsInSinglePush} commits in one batch`
      );
    }
  }

  if (hasMechanicalChunking) {
    temporalFlags.push("MECHANICAL_CHUNKING");
    score += 25;
    if (hasUniformChunking) {
      summaryReasons.push(
        `Suspiciously uniform commit sizes across ${subsequentSubstantial.length} commits (CV=${sizeUniformityCv})`
      );
    }
    if (hasAlphabeticalChunking) {
      summaryReasons.push(
        `Alphabetical file-addition pattern across ${alphabeticalRunLength} consecutive commits`
      );
    }
  }

  if (hasCumulativeVelocitySpike) {
    temporalFlags.push("CUMULATIVE_VELOCITY_SPIKE");
    score += 25;
    summaryReasons.push(
      `Added ${maxRollingWindowLines.toLocaleString()} source lines within ${windowMinutes} minutes across ${maxWindowCommitCount} commits`
    );
  }

  const temporalAnomalyScore = Math.min(100, score);
  const scriptedCommitSuspect =
    temporalFlags.some((f) => SCRIPTED_COMMIT_FLAGS.has(f)) ||
    temporalAnomalyScore >= 45;

  return {
    annotatedCommits,
    temporalFlags,
    temporalAnalysis: {
      temporalAnomalyScore,
      scriptedCommitSuspect,
      burstSequences,
      minInterCommitSeconds,
      medianInterCommitSeconds,
      maxCommitsInSinglePush,
      backdatedOrSpoofedCount,
      sizeUniformityCv,
      alphabeticalRunLength,
      maxRollingWindowLines,
      rollingWindowMinutes: windowMinutes,
      summaryReasons,
    },
  };
}

/**
 * Classifies overall team status from flags and deployment check.
 */
export function classifyTeamStatus(
  flags: AuditFlag[],
  deployment: DeploymentCheck
): AuditStatus {
  const hasHardFlag = flags.some((flag) => HARD_FLAGS.has(flag));
  if (hasHardFlag) return "FLAGGED";

  const hasWarningFlag =
    flags.includes("STRIKE_1_WARNING") ||
    flags.includes("DEPLOYMENT_UNREACHABLE") ||
    !deployment.isLive;

  if (hasWarningFlag) return "WARNING";
  return "CLEAN";
}

/**
 * Returns the effective status taking organizer override into account.
 */
export function getEffectiveStatus(team: TeamAuditResult): AuditStatus {
  if (team.override?.decision === "MANUALLY_CLEARED") return "CLEAN";
  if (team.override?.decision === "CONFIRMED_DISQUALIFIED") return "FLAGGED";
  return team.status;
}

/**
 * Computes numeric risk priority for sorting exports (lower = higher risk).
 */
export function getRiskPriorityRank(team: TeamAuditResult): number {
  const eff = getEffectiveStatus(team);
  if (eff === "FLAGGED") return 0;
  if (eff === "WARNING") return 1;
  if (eff === "AUDITING") return 2;
  if (eff === "PENDING") return 3;
  return 4;
}

/**
 * Detects duplicate repositories across all teams (same normalized owner/repo OR identical initial commit SHA)
 * and updates DUPLICATE_REPO flags, duplicateWith, and status accordingly.
 */
export function applyCrossTeamDuplicateDetection(
  teams: TeamAuditResult[]
): TeamAuditResult[] {
  const repoGroups = new Map<string, string[]>();
  const shaGroups = new Map<string, string[]>();

  for (const team of teams) {
    const fullName =
      team.repoMetadata?.fullName ||
      parseGitHubRepoUrl(team.repo_url)?.fullName ||
      "";
    if (fullName) {
      const list = repoGroups.get(fullName) ?? [];
      list.push(team.id);
      repoGroups.set(fullName, list);
    }

    const initialSha = team.repoMetadata?.initialCommitSha;
    if (initialSha) {
      const list = shaGroups.get(initialSha) ?? [];
      list.push(team.id);
      shaGroups.set(initialSha, list);
    }
  }

  const teamNameById = new Map(teams.map((t) => [t.id, t.team_name]));

  return teams.map((team) => {
    const fullName =
      team.repoMetadata?.fullName ||
      parseGitHubRepoUrl(team.repo_url)?.fullName ||
      "";
    const initialSha = team.repoMetadata?.initialCommitSha;

    const dupIds = new Set<string>();
    if (fullName) {
      for (const id of repoGroups.get(fullName) ?? []) {
        if (id !== team.id) dupIds.add(id);
      }
    }
    if (initialSha) {
      for (const id of shaGroups.get(initialSha) ?? []) {
        if (id !== team.id) dupIds.add(id);
      }
    }

    const duplicateWith = Array.from(dupIds)
      .map((id) => teamNameById.get(id) ?? id)
      .filter(Boolean);

    const hasDup = duplicateWith.length > 0;
    const filteredFlags = team.flags.filter((f) => f !== "DUPLICATE_REPO");
    const nextFlags: AuditFlag[] = hasDup
      ? [...filteredFlags, "DUPLICATE_REPO"]
      : filteredFlags;

    const nextStatus =
      team.status === "PENDING" || team.status === "AUDITING"
        ? team.status
        : classifyTeamStatus(nextFlags, team.deployment);

    return {
      ...team,
      flags: nextFlags,
      duplicateWith,
      status: nextStatus,
    };
  });
}
