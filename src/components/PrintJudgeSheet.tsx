"use client";

import React from "react";
import { FLAG_META, formatUtcTimestamp } from "@/lib/format";
import { getEffectiveStatus } from "@/lib/rules";
import { TeamAuditResult } from "@/lib/types";

export type PrintMode = "FLAGGED_ONLY" | "GROUPED_BY_PS";

interface PrintJudgeSheetProps {
  teams: TeamAuditResult[];
  mode: PrintMode;
  eventStartTime: string;
}

export function PrintJudgeSheet({
  teams,
  mode,
  eventStartTime,
}: PrintJudgeSheetProps) {
  const generatedAt = new Date().toISOString();

  const flaggedTeams = teams.filter(
    (t) => getEffectiveStatus(t) === "FLAGGED"
  );

  const groupedByPs = React.useMemo(() => {
    const groups = new Map<string, TeamAuditResult[]>();
    for (const t of teams) {
      const list = groups.get(t.ps_id) ?? [];
      list.push(t);
      groups.set(t.ps_id, list);
    }
    return Array.from(groups.entries()).sort((a, b) =>
      a[0].localeCompare(b[0])
    );
  }, [teams]);

  const renderRows = (rows: TeamAuditResult[]) => (
    <table className="w-full border-collapse text-left text-[11px]">
      <thead>
        <tr className="border-b-2 border-slate-900 bg-slate-100 text-slate-900">
          <th className="p-2">Team Name</th>
          <th className="p-2">PS_ID</th>
          <th className="p-2">Status</th>
          <th className="p-2">Temporal Score</th>
          <th className="p-2">Commits / Spikes</th>
          <th className="p-2">Commit #2</th>
          <th className="p-2">Deploy</th>
          <th className="p-2">Flags &amp; Judge Notes</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => {
          const eff = getEffectiveStatus(t);
          return (
            <tr key={t.id} className="border-b border-slate-300">
              <td className="p-2 font-semibold text-slate-900">
                <div>{t.team_name}</div>
                <div className="font-mono text-[10px] text-slate-600">
                  {t.repoMetadata?.fullName || t.repo_url}
                </div>
              </td>
              <td className="p-2 font-mono">{t.ps_id}</td>
              <td className="p-2 font-bold">{eff}</td>
              <td className="p-2 font-mono">
                {t.temporalAnalysis?.temporalAnomalyScore ?? 0}/100
              </td>
              <td className="p-2 font-mono">
                {t.totalCommits} / {t.spikeCount} spikes
              </td>
              <td className="p-2">
                {t.secondCommitProof.passed ? "Verified" : "Failed"}
              </td>
              <td className="p-2">{t.deployment.statusLabel}</td>
              <td className="p-2">
                <div>
                  {t.flags.length > 0
                    ? t.flags.map((f) => FLAG_META[f].label).join(", ")
                    : "None"}
                </div>
                {t.override?.notes && (
                  <div className="mt-0.5 italic text-slate-700">
                    Note: {t.override.notes}
                  </div>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  return (
    <div className="print-only bg-white p-4 text-slate-900">
      <div className="mb-4 flex items-end justify-between border-b-2 border-slate-900 pb-2">
        <div>
          <h1 className="text-xl font-bold">
            HackAudit — Floor Mentor &amp; Judge Verification Sheet
          </h1>
          <p className="text-xs text-slate-700">
            Mode:{" "}
            {mode === "FLAGGED_ONLY"
              ? "Flagged Teams Only"
              : "All Teams Grouped by Problem Statement (PS_ID)"}{" "}
            | Event Kickoff: {formatUtcTimestamp(eventStartTime)}
          </p>
        </div>
        <div className="text-right text-[11px] text-slate-600">
          Generated: {formatUtcTimestamp(generatedAt)}
        </div>
      </div>

      {mode === "FLAGGED_ONLY" ? (
        flaggedTeams.length === 0 ? (
          <p className="text-sm text-slate-700">No flagged teams to report.</p>
        ) : (
          renderRows(flaggedTeams)
        )
      ) : (
        <div className="space-y-6">
          {groupedByPs.map(([psId, group]) => (
            <div key={psId} className="break-inside-avoid">
              <h2 className="mb-1.5 bg-slate-200 px-2 py-1 font-mono text-xs font-bold text-slate-900">
                {psId} ({group.length} teams)
              </h2>
              {renderRows(group)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
