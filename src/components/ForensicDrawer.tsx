"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  ExternalLink,
  FileCode2,
  GitBranch,
  GitCommitHorizontal,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
  XCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  FLAG_META,
  formatDeltaFromEvent,
  formatSecondsCompact,
  formatUtcTimestamp,
} from "@/lib/format";
import { getEffectiveStatus } from "@/lib/rules";
import {
  AuditConfig,
  CommitMetric,
  OverrideDecision,
  SCRIPTED_COMMIT_FLAGS,
  TeamAuditResult,
} from "@/lib/types";

interface ForensicDrawerProps {
  team: TeamAuditResult | null;
  config: AuditConfig;
  onClose: () => void;
  onSaveOverride: (
    teamId: string,
    decision: OverrideDecision,
    notes: string
  ) => void;
}

interface ChartDatum {
  name: string;
  commitIndex: number;
  sourceAdditions: number;
  totalAdditions: number;
  isSpike: boolean;
  isMassiveFirst: boolean;
  isBurstCommit: boolean;
  secondsSincePrev: number | null;
  pushTimestamp: string | null;
  pushBatchSize: number | null;
  message: string;
  author: string;
  shortSha: string;
  date: string;
}

export function ForensicDrawer({
  team,
  config,
  onClose,
  onSaveOverride,
}: ForensicDrawerProps) {
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (team) {
      setNotes(team.override?.notes ?? "");
    }
  }, [team]);

  if (!team) return null;

  const effStatus = getEffectiveStatus(team);
  const ta = team.temporalAnalysis;

  const chartData: ChartDatum[] = team.commits.map((c: CommitMetric) => ({
    name: `#${c.index}`,
    commitIndex: c.index,
    sourceAdditions: c.sourceAdditions,
    totalAdditions: c.totalAdditions,
    isSpike: c.isSpike,
    isMassiveFirst: c.isMassiveFirst,
    isBurstCommit: Boolean(c.isBurstCommit),
    secondsSincePrev: c.secondsSincePrev ?? null,
    pushTimestamp: c.pushTimestamp ?? null,
    pushBatchSize: c.pushBatchSize ?? null,
    message: c.message,
    author: c.author,
    shortSha: c.shortSha,
    date: c.date,
  }));

  const getBarColor = (entry: ChartDatum) => {
    if (entry.commitIndex === 1) {
      return entry.isMassiveFirst ? "#f43f5e" : "#38bdf8";
    }
    if (entry.isSpike) return "#f43f5e";
    if (entry.isBurstCommit) return "#d946ef";
    return "#10b981";
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs no-print">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <aside className="relative z-10 flex h-full w-full max-w-3xl flex-col border-l border-[#334155] bg-[#0f172a] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#334155] bg-[#1e293b] px-6 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded border border-slate-600 bg-[#0f172a] px-2 py-0.5 font-mono text-xs font-semibold text-cyan-300">
                {team.ps_id}
              </span>
              <h2 className="text-lg font-bold text-slate-50">
                {team.team_name}
              </h2>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                  effStatus === "CLEAN"
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : effStatus === "WARNING"
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                      : effStatus === "FLAGGED"
                        ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                        : "border-slate-600 bg-slate-800 text-slate-300"
                }`}
              >
                {effStatus}
              </span>
              {ta?.scriptedCommitSuspect && (
                <span className="inline-flex items-center gap-1 rounded-full border border-fuchsia-500/40 bg-fuchsia-500/15 px-2.5 py-0.5 text-xs font-bold text-fuchsia-300">
                  <Bot className="h-3.5 w-3.5" />
                  SCRIPTED-COMMIT SUSPECT
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-400">
              <a
                href={team.repo_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-cyan-400 hover:underline"
              >
                {team.repoMetadata?.fullName || team.repo_url}
                <ExternalLink className="h-3 w-3" />
              </a>
              {team.deployment.url && (
                <a
                  href={team.deployment.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-slate-300 hover:text-cyan-300"
                >
                  Live: {team.deployment.statusLabel}
                  {team.deployment.responseTimeMs !== null &&
                    ` (${team.deployment.responseTimeMs}ms)`}
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#334155] bg-[#0f172a] p-2 text-slate-400 hover:text-white"
            aria-label="Close forensic drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {/* Active Flags & Duplicate Alert */}
          {(team.flags.length > 0 || team.duplicateWith.length > 0) && (
            <div className="rounded-xl border border-[#334155] bg-[#1e293b] p-4">
              <h3 className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                <ShieldAlert className="h-4 w-4 text-rose-400" />
                Triggered Rules &amp; Flags
              </h3>
              <div className="space-y-2">
                {team.flags.map((flag) => {
                  const meta = FLAG_META[flag];
                  const isScript = SCRIPTED_COMMIT_FLAGS.has(flag);
                  return (
                    <div
                      key={flag}
                      className={`flex items-start justify-between gap-3 rounded-lg border px-3 py-2 text-xs ${
                        isScript
                          ? "border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-200"
                          : meta.severity === "hard"
                            ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
                            : "border-amber-500/30 bg-amber-500/10 text-amber-200"
                      }`}
                    >
                      <div>
                        <span className="font-mono font-bold">{flag}</span>
                        <p className="mt-0.5 text-[11px] opacity-90">
                          {meta.description}
                        </p>
                      </div>
                      <span className="shrink-0 rounded bg-black/30 px-2 py-0.5 text-[10px] font-bold uppercase">
                        {isScript ? "anti-bypass" : meta.severity}
                      </span>
                    </div>
                  );
                })}
                {team.duplicateWith.length > 0 && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
                    Duplicate repository or initial commit SHA shared with:{" "}
                    <span className="font-bold">
                      {team.duplicateWith.join(", ")}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Anti-Bypass & Temporal Forensics Card */}
          {ta && (
            <div className="rounded-xl border border-[#334155] bg-[#1e293b] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Activity className="h-4 w-4 text-fuchsia-400" />
                  Commit-Splitting &amp; Temporal Forensics
                </h3>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">
                    Temporal Anomaly Score:
                  </span>
                  <span
                    className={`rounded-md border px-2 py-0.5 font-mono text-xs font-bold ${
                      ta.temporalAnomalyScore >= 50
                        ? "border-fuchsia-500/40 bg-fuchsia-500/20 text-fuchsia-300"
                        : ta.temporalAnomalyScore >= 20
                          ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                          : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    {ta.temporalAnomalyScore} / 100
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg border border-[#334155] bg-[#0f172a] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Median / Min Cadence
                  </div>
                  <div className="mt-1 font-mono text-xs font-semibold text-slate-100">
                    {formatSecondsCompact(ta.medianInterCommitSeconds)} /{" "}
                    {formatSecondsCompact(ta.minInterCommitSeconds)}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-400">
                    {ta.burstSequences} burst chain(s)
                  </div>
                </div>

                <div className="rounded-lg border border-[#334155] bg-[#0f172a] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    PushEvent Clustering
                  </div>
                  <div className="mt-1 font-mono text-xs font-semibold text-slate-100">
                    Max {ta.maxCommitsInSinglePush} / push
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-400">
                    {ta.backdatedOrSpoofedCount} timestamp drift(s)
                  </div>
                </div>

                <div className="rounded-lg border border-[#334155] bg-[#0f172a] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Chunk Uniformity / Alpha
                  </div>
                  <div className="mt-1 font-mono text-xs font-semibold text-slate-100">
                    CV:{" "}
                    {ta.sizeUniformityCv !== null ? ta.sizeUniformityCv : "—"}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-400">
                    Alpha run: {ta.alphabeticalRunLength} commits
                  </div>
                </div>

                <div className="rounded-lg border border-[#334155] bg-[#0f172a] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    {ta.rollingWindowMinutes}m Rolling Velocity
                  </div>
                  <div
                    className={`mt-1 font-mono text-xs font-semibold ${
                      ta.maxRollingWindowLines > config.rollingWindowMaxLines
                        ? "text-rose-400"
                        : "text-emerald-400"
                    }`}
                  >
                    {ta.maxRollingWindowLines.toLocaleString()} lines
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-400">
                    Limit: {config.rollingWindowMaxLines.toLocaleString()}
                  </div>
                </div>
              </div>

              {ta.summaryReasons.length > 0 && (
                <ul className="mt-3 space-y-1 rounded-lg border border-fuchsia-500/30 bg-fuchsia-950/20 p-3 text-xs text-fuchsia-200">
                  {ta.summaryReasons.map((reason, idx) => (
                    <li key={idx}>• {reason}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Repo Metadata Grid */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-[#334155] bg-[#1e293b] p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Creation Timestamp vs Event Start
              </div>
              <div className="mt-1.5 font-mono text-sm font-semibold text-slate-100">
                {formatUtcTimestamp(team.repoMetadata?.createdAt)}
              </div>
              <div
                className={`mt-1 text-xs font-medium ${
                  (team.repoMetadata?.deltaFromEventMs ?? 0) < 0
                    ? "text-rose-400"
                    : "text-emerald-400"
                }`}
              >
                {formatDeltaFromEvent(team.repoMetadata?.deltaFromEventMs)}
              </div>
            </div>

            <div className="rounded-xl border border-[#334155] bg-[#1e293b] p-4">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <span>Ownership &amp; Contributors</span>
                <GitBranch className="h-3.5 w-3.5 text-slate-400" />
              </div>
              <div className="mt-1.5 flex items-center gap-2 text-xs">
                <span className="text-slate-300">
                  Owner:{" "}
                  <span className="font-mono font-semibold text-slate-100">
                    {team.repoMetadata?.owner ?? "—"}
                  </span>
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    team.repoMetadata?.isFork
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-emerald-500/15 text-emerald-300"
                  }`}
                >
                  {team.repoMetadata?.isFork ? "FORKED" : "ORIGINAL"}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-slate-400" />
                {team.repoMetadata?.contributors?.length ? (
                  team.repoMetadata.contributors.map((c) => (
                    <span
                      key={c}
                      className="rounded border border-[#334155] bg-[#0f172a] px-2 py-0.5 font-mono text-[11px] text-slate-300"
                    >
                      @{c}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-slate-500">
                    No contributor data
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Commit-by-Commit Bar Chart */}
          <div className="rounded-xl border border-[#334155] bg-[#1e293b] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <GitCommitHorizontal className="h-4 w-4 text-cyan-400" />
                  Commit-by-Commit Timeline &amp; Spike Chart
                </h3>
                <p className="text-xs text-slate-400">
                  Commit #1 allowance:{" "}
                  <span className="font-mono text-sky-300">
                    {config.firstCommitMaxLines.toLocaleString()}
                  </span>{" "}
                  · Spike limit:{" "}
                  <span className="font-mono text-rose-300">
                    {config.subsequentMaxLines.toLocaleString()}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-xs bg-sky-400" /> Commit #1
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" /> Normal
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-xs bg-fuchsia-500" /> Burst/Scripted
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-xs bg-rose-500" /> Line Spike
                </span>
              </div>
            </div>

            {chartData.length === 0 ? (
              <div className="flex h-52 items-center justify-center rounded-lg border border-dashed border-[#334155] bg-[#0f172a] text-xs text-slate-500">
                No commit history available.
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 12, right: 16, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#334155"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="name"
                      stroke="#94a3b8"
                      tick={{ fill: "#94a3b8", fontSize: 11 }}
                    />
                    <YAxis
                      stroke="#94a3b8"
                      tick={{ fill: "#94a3b8", fontSize: 11 }}
                    />
                    <Tooltip
                      cursor={{ fill: "rgba(51, 65, 85, 0.35)" }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const d = payload[0].payload as ChartDatum;
                        return (
                          <div className="max-w-xs rounded-lg border border-[#334155] bg-[#0f172a] p-3 text-xs shadow-xl">
                            <div className="flex items-center justify-between gap-2 font-mono font-bold text-slate-100">
                              <span>
                                Commit {d.name} ({d.shortSha})
                              </span>
                              {(d.isSpike || d.isMassiveFirst) && (
                                <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-300">
                                  SPIKE
                                </span>
                              )}
                              {d.isBurstCommit && !d.isSpike && (
                                <span className="rounded bg-fuchsia-500/20 px-1.5 py-0.5 text-[10px] text-fuchsia-300">
                                  BURST
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-slate-300">{d.message}</p>
                            <div className="mt-2 space-y-0.5 font-mono text-[11px]">
                              <div className="text-cyan-300">
                                Source: +{d.sourceAdditions.toLocaleString()}{" "}
                                lines (Raw: +{d.totalAdditions.toLocaleString()})
                              </div>
                              {d.secondsSincePrev !== null && (
                                <div className="text-fuchsia-300">
                                  Interval: +
                                  {formatSecondsCompact(d.secondsSincePrev)} after
                                  prev
                                </div>
                              )}
                              <div className="text-slate-400">
                                Author: {formatUtcTimestamp(d.date)}
                              </div>
                              {d.pushTimestamp && (
                                <div className="text-amber-300">
                                  Server Push: {formatUtcTimestamp(d.pushTimestamp)}{" "}
                                  ({d.pushBatchSize ?? 1} in push)
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      }}
                    />
                    <ReferenceLine
                      y={config.subsequentMaxLines}
                      stroke="#f43f5e"
                      strokeDasharray="6 4"
                      strokeWidth={2}
                      label={{
                        value: `Spike Limit (${config.subsequentMaxLines})`,
                        position: "insideTopRight",
                        fill: "#fda4af",
                        fontSize: 11,
                      }}
                    />
                    <Bar dataKey="sourceAdditions" radius={[4, 4, 0, 0]}>
                      {chartData.map((entry, idx) => (
                        <Cell key={`bar-${idx}`} fill={getBarColor(entry)} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Commit #2 Identity Snippet */}
          <div className="rounded-xl border border-[#334155] bg-[#1e293b] p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <FileCode2 className="h-4 w-4 text-cyan-400" />
                Commit #2 Mandatory Identity Proof
              </h3>
              {team.secondCommitProof.passed ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Verified
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-xs font-semibold text-rose-300">
                  <XCircle className="h-3.5 w-3.5" />
                  Failed
                </span>
              )}
            </div>
            <p className="mt-1.5 text-xs text-slate-300">
              {team.secondCommitProof.reason}
            </p>
            <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
              <span
                className={`rounded border px-2 py-0.5 ${
                  team.secondCommitProof.matchedTeamName
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                }`}
              >
                Team Name (&ldquo;{team.team_name}&rdquo;):{" "}
                {team.secondCommitProof.matchedTeamName ? "Matched" : "Missing"}
              </span>
              <span
                className={`rounded border px-2 py-0.5 ${
                  team.secondCommitProof.matchedPsId
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                }`}
              >
                PS_ID (&ldquo;{team.ps_id}&rdquo;):{" "}
                {team.secondCommitProof.matchedPsId ? "Matched" : "Missing"}
              </span>
            </div>

            {team.secondCommitProof.snippet && (
              <div className="mt-3">
                <div className="mb-1 font-mono text-[11px] text-slate-400">
                  Extracted from {team.secondCommitProof.matchedFile ?? "file"}{" "}
                  at Commit #2:
                </div>
                <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg border border-[#334155] bg-[#0f172a] p-3 font-mono text-xs text-cyan-200">
                  {team.secondCommitProof.snippet}
                </pre>
              </div>
            )}
          </div>

          {/* Commit Breakdown Table with Intervals & Push Timestamps */}
          {team.commits.length > 0 && (
            <div className="rounded-xl border border-[#334155] bg-[#1e293b] p-4">
              <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Chronological Commit Log ({team.commits.length} inspected)
              </h3>
              <div className="max-h-60 overflow-y-auto rounded-lg border border-[#334155]">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[#0f172a] text-[11px] text-slate-400">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">SHA</th>
                      <th className="px-3 py-2">Cadence</th>
                      <th className="px-3 py-2">Author / Push Time</th>
                      <th className="px-3 py-2">Message</th>
                      <th className="px-3 py-2 text-right">Source +Lines</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#334155]/60">
                    {team.commits.map((c) => (
                      <tr
                        key={c.sha}
                        className={
                          c.isSpike || c.isMassiveFirst
                            ? "bg-rose-500/10"
                            : c.isBurstCommit
                              ? "bg-fuchsia-500/10"
                              : "bg-[#0f172a]/30"
                        }
                      >
                        <td className="px-3 py-2 font-mono text-slate-300">
                          #{c.index}
                        </td>
                        <td className="px-3 py-2 font-mono text-cyan-400">
                          {c.shortSha}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px]">
                          {c.secondsSincePrev !== null &&
                          c.secondsSincePrev !== undefined ? (
                            <span
                              className={
                                c.isBurstCommit
                                  ? "font-bold text-fuchsia-300"
                                  : "text-slate-400"
                              }
                            >
                              +{formatSecondsCompact(c.secondsSincePrev)}
                            </span>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono text-[10px]">
                          <div className="text-slate-300">
                            A: {formatUtcTimestamp(c.date)}
                          </div>
                          {c.pushTimestamp && (
                            <div className="text-amber-300/90">
                              P: {formatUtcTimestamp(c.pushTimestamp)} (
                              {c.pushBatchSize ?? 1})
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-200">
                          {c.message || "(no message)"}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono font-semibold ${
                            c.isSpike || c.isMassiveFirst
                              ? "text-rose-400"
                              : c.isBurstCommit
                                ? "text-fuchsia-300"
                                : "text-emerald-400"
                          }`}
                        >
                          +{c.sourceAdditions.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Organizer Override Section */}
          <div className="rounded-xl border border-[#334155] bg-[#1e293b] p-4">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-100">
              <ShieldCheck className="h-4 w-4 text-cyan-400" />
              Organizer Override &amp; Judge Notes
            </h3>
            <p className="mb-3 text-xs text-slate-400">
              Manually clear a false positive or confirm disqualification after reviewing commit forensics.
            </p>

            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Judge notes (e.g., Verified team built UI live at mentor desk; cleared Strike 1)..."
              className="w-full rounded-lg border border-[#334155] bg-[#0f172a] p-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onSaveOverride(team.id, "MANUALLY_CLEARED", notes)
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  team.override?.decision === "MANUALLY_CLEARED"
                    ? "border-emerald-500 bg-emerald-600 text-white"
                    : "border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Mark as Manually Cleared
              </button>

              <button
                type="button"
                onClick={() =>
                  onSaveOverride(team.id, "CONFIRMED_DISQUALIFIED", notes)
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  team.override?.decision === "CONFIRMED_DISQUALIFIED"
                    ? "border-rose-500 bg-rose-600 text-white"
                    : "border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Confirm Disqualification
              </button>

              {team.override?.decision && team.override.decision !== "NONE" && (
                <button
                  type="button"
                  onClick={() => onSaveOverride(team.id, "NONE", notes)}
                  className="rounded-lg border border-[#334155] bg-[#0f172a] px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white"
                >
                  Reset to Automated
                </button>
              )}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
