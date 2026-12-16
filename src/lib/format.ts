import { AuditFlag } from "./types";

export const FLAG_META: Record<
  AuditFlag,
  { label: string; severity: "hard" | "warning"; description: string }
> = {
  CREATED_BEFORE_EVENT: {
    label: "Created Before Event",
    severity: "hard",
    description: "Repository creation timestamp predates Event Kickoff Time.",
  },
  IS_FORK: {
    label: "Forked Repo",
    severity: "hard",
    description: "Repository is a fork of an existing GitHub repository.",
  },
  DUPLICATE_REPO: {
    label: "Duplicate Repo",
    severity: "hard",
    description: "Shares owner/repo URL or initial commit SHA with another team.",
  },
  REPO_INACCESSIBLE: {
    label: "Repo Inaccessible",
    severity: "hard",
    description: "Repository is private, invalid, or returned an API error.",
  },
  LESS_THAN_2_COMMITS: {
    label: "< 2 Commits",
    severity: "hard",
    description: "Fewer than 2 commits found; cannot verify Commit #2 proof.",
  },
  INVALID_2ND_COMMIT: {
    label: "Invalid 2nd Commit",
    severity: "hard",
    description:
      "Commit #2 did not update a doc file containing both Team Name and PS_ID.",
  },
  MASSIVE_COMMIT_1: {
    label: "Massive Commit #1",
    severity: "hard",
    description: "Commit #1 exceeded the allowed initial AI/scaffolding limit.",
  },
  FLAGGED_2_STRIKES: {
    label: "2+ Code Spikes",
    severity: "hard",
    description: "Two or more subsequent commits exceeded the line spike limit.",
  },
  INHUMAN_COMMIT_CADENCE: {
    label: "Burst Cadence",
    severity: "hard",
    description:
      "Rapid-fire sequence of commits pushed seconds/minutes apart (possible commit-splitting script).",
  },
  SERVER_PUSH_CLUSTERING: {
    label: "Push Clustering / Backdated",
    severity: "hard",
    description:
      "Bulk PushEvent batching or mismatch between local author timestamps and GitHub server PushEvent time.",
  },
  MECHANICAL_CHUNKING: {
    label: "Mechanical Chunking",
    severity: "hard",
    description:
      "Suspiciously uniform commit sizes or alphabetical file additions typical of automated slicing.",
  },
  CUMULATIVE_VELOCITY_SPIKE: {
    label: "Rolling Velocity Spike",
    severity: "hard",
    description:
      "Unusually high cumulative source lines added across multiple commits within the rolling time window.",
  },
  STRIKE_1_WARNING: {
    label: "Strike 1 Spike",
    severity: "warning",
    description: "One subsequent commit exceeded the line spike limit.",
  },
  DEPLOYMENT_UNREACHABLE: {
    label: "Deploy Unreachable",
    severity: "warning",
    description: "Live deployed URL returned non-2xx/3xx status or timed out.",
  },
};

export function formatUtcTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

export function formatSecondsCompact(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return "—";
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (mins < 60) return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  return remMin > 0 ? `${hrs}h ${remMin}m` : `${hrs}h`;
}

export function formatDeltaFromEvent(deltaMs: number | null | undefined): string {
  if (deltaMs === null || deltaMs === undefined || Number.isNaN(deltaMs)) {
    return "—";
  }
  const abs = Math.abs(deltaMs);
  const totalMinutes = Math.round(abs / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (days === 0 && mins > 0) parts.push(`${mins}m`);
  if (parts.length === 0) parts.push("0m");

  const sign = deltaMs >= 0 ? "+" : "-";
  const suffix = deltaMs >= 0 ? "after kickoff" : "BEFORE kickoff";
  return `${sign}${parts.join(" ")} ${suffix}`;
}

export function isoToDatetimeLocalValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function datetimeLocalToIsoUtc(localVal: string): string {
  if (!localVal) return new Date().toISOString();
  const date = new Date(localVal);
  if (Number.isNaN(date.getTime())) return new Date().toISOString();
  return date.toISOString();
}
