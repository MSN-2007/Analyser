export type AuditFlag =
  | "CREATED_BEFORE_EVENT"
  | "IS_FORK"
  | "DUPLICATE_REPO"
  | "REPO_INACCESSIBLE"
  | "LESS_THAN_2_COMMITS"
  | "INVALID_2ND_COMMIT"
  | "MASSIVE_COMMIT_1"
  | "STRIKE_1_WARNING"
  | "FLAGGED_2_STRIKES"
  | "INHUMAN_COMMIT_CADENCE"
  | "SERVER_PUSH_CLUSTERING"
  | "MECHANICAL_CHUNKING"
  | "CUMULATIVE_VELOCITY_SPIKE"
  | "DEPLOYMENT_UNREACHABLE";

export const HARD_FLAGS: ReadonlySet<AuditFlag> = new Set([
  "CREATED_BEFORE_EVENT",
  "IS_FORK",
  "DUPLICATE_REPO",
  "REPO_INACCESSIBLE",
  "LESS_THAN_2_COMMITS",
  "INVALID_2ND_COMMIT",
  "MASSIVE_COMMIT_1",
  "FLAGGED_2_STRIKES",
  "INHUMAN_COMMIT_CADENCE",
  "SERVER_PUSH_CLUSTERING",
  "MECHANICAL_CHUNKING",
  "CUMULATIVE_VELOCITY_SPIKE",
]);

export const SCRIPTED_COMMIT_FLAGS: ReadonlySet<AuditFlag> = new Set([
  "INHUMAN_COMMIT_CADENCE",
  "SERVER_PUSH_CLUSTERING",
  "MECHANICAL_CHUNKING",
  "CUMULATIVE_VELOCITY_SPIKE",
]);

export type AuditStatus = "PENDING" | "AUDITING" | "CLEAN" | "WARNING" | "FLAGGED";

export type OverrideDecision =
  | "NONE"
  | "MANUALLY_CLEARED"
  | "CONFIRMED_DISQUALIFIED";

export interface AuditConfig {
  githubToken: string;
  eventStartTime: string; // ISO UTC string
  firstCommitMaxLines: number;
  subsequentMaxLines: number;
  strikesToFlag: number;
  rollingWindowMinutes: number;
  rollingWindowMaxLines: number;
}

export interface TeamInput {
  id: string;
  team_name: string;
  ps_id: string;
  repo_url: string;
  deployed_url: string;
}

export interface CommitMetric {
  index: number; // 1-based chronological order
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string; // Local Git author/committer timestamp
  pushTimestamp?: string | null; // Unforgeable GitHub server PushEvent timestamp
  pushBatchSize?: number | null; // Number of commits pushed in that PushEvent
  secondsSincePrev?: number | null; // Delta from previous commit
  isBurstCommit?: boolean; // Rapid-fire interval
  sourceAdditions: number;
  totalAdditions: number;
  totalDeletions: number;
  filesChanged: number;
  isSpike: boolean;
  isMassiveFirst: boolean;
  touchedFiles: string[];
}

export interface TemporalAnalysis {
  temporalAnomalyScore: number; // 0 - 100
  scriptedCommitSuspect: boolean;
  burstSequences: number;
  minInterCommitSeconds: number | null;
  medianInterCommitSeconds: number | null;
  maxCommitsInSinglePush: number;
  backdatedOrSpoofedCount: number;
  sizeUniformityCv: number | null; // Coefficient of variation for Commit #2+ sizes
  alphabeticalRunLength: number; // Max consecutive ascending alphabetical file additions
  maxRollingWindowLines: number;
  rollingWindowMinutes: number;
  summaryReasons: string[];
}

export interface SecondCommitProof {
  checked: boolean;
  passed: boolean;
  matchedFile: string | null;
  candidateFiles: string[];
  snippet: string | null;
  matchedTeamName: boolean;
  matchedPsId: boolean;
  reason: string;
}

export interface DeploymentCheck {
  url: string;
  checkedAt: string | null;
  statusCode: number | null;
  statusLabel: string;
  isLive: boolean;
  responseTimeMs: number | null;
  error?: string;
}

export interface RepoMetadata {
  owner: string;
  repo: string;
  fullName: string;
  htmlUrl: string;
  createdAt: string | null;
  deltaFromEventMs: number | null;
  isFork: boolean;
  defaultBranch: string | null;
  contributors: string[];
  initialCommitSha: string | null;
}

export interface JudgeOverride {
  decision: OverrideDecision;
  notes: string;
  updatedAt: string | null;
}

export interface TeamAuditResult extends TeamInput {
  status: AuditStatus;
  flags: AuditFlag[];
  repoMetadata: RepoMetadata | null;
  commits: CommitMetric[];
  totalCommits: number;
  spikeCount: number;
  temporalAnalysis: TemporalAnalysis;
  secondCommitProof: SecondCommitProof;
  deployment: DeploymentCheck;
  duplicateWith: string[];
  errorMessage?: string;
  auditedAt: string | null;
  override: JudgeOverride;
  watched?: boolean;
}

export interface RateLimitInfo {
  limit: number;
  remaining: number;
  resetAt: string;
  authenticated: boolean;
}

export interface AuditStreamEvent {
  type: "start" | "progress" | "complete" | "error";
  completed?: number;
  total?: number;
  result?: TeamAuditResult;
  results?: TeamAuditResult[];
  rateLimit?: RateLimitInfo | null;
  message?: string;
}
