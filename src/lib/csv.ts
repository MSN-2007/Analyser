import { getEffectiveStatus, getRiskPriorityRank } from "./rules";
import { TeamAuditResult, TeamInput } from "./types";

/**
 * Parses CSV or TSV (Google Sheets paste) rows into TeamInput objects.
 * Supports optional header row: team_name, ps_id, repo_url, deployed_url
 */
export function parseTeamsCsvOrTsv(rawText: string): TeamInput[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  const results: TeamInput[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const delimiter = line.includes("\t") ? "\t" : ",";
    const cols = splitDelimitedLine(line, delimiter).map((c) => c.trim());

    if (cols.length < 3) continue;

    // Skip header row if detected
    const firstLower = cols[0].toLowerCase().replace(/[^a-z_]/g, "");
    const secondLower = (cols[1] ?? "").toLowerCase().replace(/[^a-z_]/g, "");
    if (
      i === 0 &&
      (firstLower.includes("team") ||
        firstLower === "name" ||
        secondLower.includes("psid") ||
        secondLower.includes("ps_id"))
    ) {
      continue;
    }

    const team_name = cols[0] ?? "";
    const ps_id = cols[1] ?? "";
    const repo_url = cols[2] ?? "";
    const deployed_url = cols[3] ?? "";

    if (!team_name || !repo_url) continue;

    results.push({
      id: `team-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
      team_name,
      ps_id: ps_id || "UNASSIGNED",
      repo_url,
      deployed_url,
    });
  }

  return results;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  if (delimiter === "\t") {
    return line.split("\t").map((cell) => cell.replace(/^"|"$/g, ""));
  }

  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells;
}

function escapeCsvField(
  value: string | number | boolean | null | undefined
): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports clean spreadsheet-ready CSV sorted by risk priority (Flagged -> Warning -> Clean,
 * highest temporal anomaly score first) and then PS_ID.
 */
export function buildAuditCsv(teams: TeamAuditResult[]): string {
  const sorted = [...teams].sort((a, b) => {
    const rankDiff = getRiskPriorityRank(a) - getRiskPriorityRank(b);
    if (rankDiff !== 0) return rankDiff;
    const scoreDiff =
      (b.temporalAnalysis?.temporalAnomalyScore ?? 0) -
      (a.temporalAnalysis?.temporalAnomalyScore ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    const psDiff = a.ps_id.localeCompare(b.ps_id);
    if (psDiff !== 0) return psDiff;
    return a.team_name.localeCompare(b.team_name);
  });

  const headers = [
    "Risk Priority",
    "Effective Status",
    "PS_ID",
    "Team Name",
    "Scripted-Commit Suspect",
    "Temporal Anomaly Score",
    "Automated Status",
    "Override Decision",
    "Judge Notes",
    "Repo URL",
    "Repo Created At (UTC)",
    "Is Fork",
    "Total Commits",
    "Code Spikes",
    "Max Rolling Window Lines",
    "Commit #2 Proof",
    "Commit #2 File",
    "Deployed URL",
    "Deployment Status",
    "Response Time (ms)",
    "Active Flags",
    "Temporal Reasons",
    "Duplicate With",
    "Audited At",
  ];

  const rows = sorted.map((t, idx) => [
    idx + 1,
    getEffectiveStatus(t),
    t.ps_id,
    t.team_name,
    t.temporalAnalysis?.scriptedCommitSuspect ? "YES" : "NO",
    t.temporalAnalysis?.temporalAnomalyScore ?? 0,
    t.status,
    t.override?.decision ?? "NONE",
    t.override?.notes ?? "",
    t.repo_url,
    t.repoMetadata?.createdAt ?? "",
    t.repoMetadata ? (t.repoMetadata.isFork ? "YES" : "NO") : "",
    t.totalCommits,
    t.spikeCount,
    t.temporalAnalysis?.maxRollingWindowLines ?? 0,
    t.secondCommitProof.passed ? "VERIFIED" : "FAILED",
    t.secondCommitProof.matchedFile ?? "",
    t.deployed_url,
    t.deployment.statusLabel,
    t.deployment.responseTimeMs ?? "",
    t.flags.join(" | "),
    (t.temporalAnalysis?.summaryReasons ?? []).join(" | "),
    t.duplicateWith.join(" | "),
    t.auditedAt ?? "",
  ]);

  return [
    headers.map(escapeCsvField).join(","),
    ...rows.map((row) => row.map(escapeCsvField).join(",")),
  ].join("\r\n");
}
