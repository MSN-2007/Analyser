"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bot,
  CheckCircle2,
  ExternalLink,
  Eye,
  Filter,
  Loader2,
  RotateCcw,
  RotateCw,
  Search,
  ShieldBan,
  ShieldCheck,
  Star,
  XCircle,
} from "lucide-react";
import { FLAG_META, formatUtcTimestamp } from "@/lib/format";
import { getEffectiveStatus } from "@/lib/rules";
import {
  AuditStatus,
  OverrideDecision,
  SCRIPTED_COMMIT_FLAGS,
  TeamAuditResult,
} from "@/lib/types";

type StatusFilter =
  | "ALL"
  | "WATCHED"
  | "FLAGGED"
  | "SCRIPTED"
  | "WARNING"
  | "CLEAN";
type SortField =
  | "status"
  | "temporalScore"
  | "ps_id"
  | "team_name"
  | "totalCommits"
  | "spikeCount"
  | "createdAt";

interface AuditTableProps {
  teams: TeamAuditResult[];
  selectedTeamId: string | null;
  auditingTeamIds: Set<string>;
  onSelectTeam: (team: TeamAuditResult) => void;
  onRerunTeam: (team: TeamAuditResult) => void;
  onToggleWatch: (teamId: string) => void;
  onWatchIds: (teamIds: string[], watched: boolean) => void;
  onQuickMark: (teamId: string, decision: OverrideDecision) => void;
}

const STATUS_RANK: Record<AuditStatus, number> = {
  FLAGGED: 0,
  WARNING: 1,
  AUDITING: 2,
  PENDING: 3,
  CLEAN: 4,
};

export function AuditTable({
  teams,
  selectedTeamId,
  auditingTeamIds,
  onSelectTeam,
  onRerunTeam,
  onToggleWatch,
  onWatchIds,
  onQuickMark,
}: AuditTableProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [psFilter, setPsFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortField, setSortField] = useState<SortField>("status");
  const [sortAsc, setSortAsc] = useState(true);

  const psOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of teams) {
      counts.set(t.ps_id, (counts.get(t.ps_id) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) =>
      a[0].localeCompare(b[0])
    );
  }, [teams]);

  const statusCounts = useMemo(() => {
    let flagged = 0;
    let scripted = 0;
    let warning = 0;
    let clean = 0;
    let watched = 0;
    for (const t of teams) {
      const eff = getEffectiveStatus(t);
      if (eff === "FLAGGED") flagged += 1;
      else if (eff === "WARNING") warning += 1;
      else if (eff === "CLEAN") clean += 1;
      if (t.temporalAnalysis?.scriptedCommitSuspect) scripted += 1;
      if (t.watched) watched += 1;
    }
    return { all: teams.length, watched, flagged, scripted, warning, clean };
  }, [teams]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = teams.filter((team) => {
      const eff = getEffectiveStatus(team);
      if (statusFilter === "WATCHED") {
        if (!team.watched) return false;
      } else if (statusFilter === "SCRIPTED") {
        if (!team.temporalAnalysis?.scriptedCommitSuspect) return false;
      } else if (statusFilter !== "ALL" && eff !== statusFilter) {
        return false;
      }
      if (psFilter !== "ALL" && team.ps_id !== psFilter) return false;
      if (q) {
        const owner = team.repoMetadata?.owner?.toLowerCase() ?? "";
        const fullName = team.repoMetadata?.fullName?.toLowerCase() ?? "";
        const repoUrl = team.repo_url.toLowerCase();
        const teamName = team.team_name.toLowerCase();
        if (
          !teamName.includes(q) &&
          !owner.includes(q) &&
          !fullName.includes(q) &&
          !repoUrl.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case "status":
          cmp =
            STATUS_RANK[getEffectiveStatus(a)] -
            STATUS_RANK[getEffectiveStatus(b)];
          if (cmp === 0) {
            cmp =
              (b.temporalAnalysis?.temporalAnomalyScore ?? 0) -
              (a.temporalAnalysis?.temporalAnomalyScore ?? 0);
          }
          break;
        case "temporalScore":
          cmp =
            (a.temporalAnalysis?.temporalAnomalyScore ?? 0) -
            (b.temporalAnalysis?.temporalAnomalyScore ?? 0);
          break;
        case "ps_id":
          cmp = a.ps_id.localeCompare(b.ps_id);
          break;
        case "team_name":
          cmp = a.team_name.localeCompare(b.team_name);
          break;
        case "totalCommits":
          cmp = a.totalCommits - b.totalCommits;
          break;
        case "spikeCount":
          cmp = a.spikeCount - b.spikeCount;
          break;
        case "createdAt": {
          const aTime = a.repoMetadata?.createdAt
            ? Date.parse(a.repoMetadata.createdAt)
            : 0;
          const bTime = b.repoMetadata?.createdAt
            ? Date.parse(b.repoMetadata.createdAt)
            : 0;
          cmp = aTime - bTime;
          break;
        }
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [teams, statusFilter, psFilter, searchQuery, sortField, sortAsc]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((v) => !v);
    } else {
      setSortField(field);
      setSortAsc(
        field === "status" || field === "ps_id" || field === "team_name"
      );
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3 w-3 text-slate-500" />;
    }
    return sortAsc ? (
      <ArrowUp className="h-3 w-3 text-cyan-400" />
    ) : (
      <ArrowDown className="h-3 w-3 text-cyan-400" />
    );
  };

  const renderStatusBadge = (team: TeamAuditResult) => {
    const isRowAuditing =
      auditingTeamIds.has(team.id) || team.status === "AUDITING";
    if (isRowAuditing) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
          <Loader2 className="h-3 w-3 animate-spin" />
          AUDITING
        </span>
      );
    }
    const eff = getEffectiveStatus(team);
    const hasOverride =
      team.override?.decision && team.override.decision !== "NONE";
    const isScripted = team.temporalAnalysis?.scriptedCommitSuspect;

    return (
      <div className="flex flex-col items-start gap-1">
        {eff === "CLEAN" ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
            CLEAN
          </span>
        ) : eff === "WARNING" ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-300">
            WARNING
          </span>
        ) : eff === "FLAGGED" ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-bold text-rose-300">
            FLAGGED
          </span>
        ) : (
          <span className="inline-flex items-center rounded-full border border-slate-600 bg-slate-800 px-2.5 py-0.5 text-[11px] font-semibold text-slate-300">
            PENDING
          </span>
        )}
        {isScripted && (
          <span className="inline-flex items-center gap-1 rounded border border-fuchsia-500/40 bg-fuchsia-500/15 px-1.5 py-0.5 text-[10px] font-bold text-fuchsia-300">
            <Bot className="h-2.5 w-2.5" />
            SCRIPTED SUSPECT
          </span>
        )}
        {hasOverride && (
          <span className="text-[10px] font-medium text-cyan-300">
            {team.override.decision === "MANUALLY_CLEARED"
              ? "Judge Cleared"
              : "Judge Confirmed"}
          </span>
        )}
      </div>
    );
  };

  return (
    <section className="rounded-xl border border-[#334155] bg-[#1e293b] shadow-lg shadow-black/20">
      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 border-b border-[#334155] p-4 lg:flex-row lg:items-center lg:justify-between">
        {/* Status Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "ALL", label: "All", count: statusCounts.all },
              { key: "WATCHED", label: "Watched", count: statusCounts.watched },
              { key: "FLAGGED", label: "Flagged", count: statusCounts.flagged },
              {
                key: "SCRIPTED",
                label: "Scripted-Commit Suspect",
                count: statusCounts.scripted,
              },
              {
                key: "WARNING",
                label: "Strike 1 Warning",
                count: statusCounts.warning,
              },
              { key: "CLEAN", label: "Clean", count: statusCounts.clean },
            ] as const
          ).map((pill) => {
            const active = statusFilter === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                onClick={() => setStatusFilter(pill.key)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? pill.key === "WATCHED"
                      ? "border-amber-400 bg-amber-400/20 text-amber-200"
                      : pill.key === "FLAGGED"
                        ? "border-rose-500 bg-rose-500/20 text-rose-200"
                        : pill.key === "SCRIPTED"
                          ? "border-fuchsia-500 bg-fuchsia-500/20 text-fuchsia-200"
                          : pill.key === "WARNING"
                            ? "border-amber-500 bg-amber-500/20 text-amber-200"
                            : pill.key === "CLEAN"
                              ? "border-emerald-500 bg-emerald-500/20 text-emerald-200"
                              : "border-cyan-500 bg-cyan-500/20 text-cyan-200"
                    : "border-[#334155] bg-[#0f172a] text-slate-300 hover:border-slate-500"
                }`}
              >
                <span>{pill.label}</span>
                <span className="rounded-full bg-black/30 px-1.5 py-0.2 font-mono text-[11px]">
                  {pill.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* PS_ID Filter + Search + Watchlist Helpers */}
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          {filteredAndSorted.length > 0 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onWatchIds(
                    filteredAndSorted.map((t) => t.id),
                    true
                  )
                }
                title="Add all currently filtered teams to Watchlist"
                className="inline-flex items-center gap-1 rounded-lg border border-[#334155] bg-[#0f172a] px-2.5 py-1.5 text-[11px] font-medium text-amber-200 hover:border-amber-400/60"
              >
                <Star className="h-3 w-3 text-amber-400" />
                Watch Visible
              </button>
              {statusCounts.watched > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onWatchIds(
                      teams.map((t) => t.id),
                      false
                    )
                  }
                  title="Clear Watchlist"
                  className="rounded-lg border border-[#334155] bg-[#0f172a] px-2 py-1.5 text-[11px] text-slate-400 hover:text-white"
                >
                  Clear Watch
                </button>
              )}
            </div>
          )}
          <div className="relative flex items-center">
            <Filter className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
            <select
              value={psFilter}
              onChange={(e) => setPsFilter(e.target.value)}
              className="w-full sm:w-52 appearance-none rounded-lg border border-[#334155] bg-[#0f172a] py-1.5 pl-8 pr-7 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            >
              <option value="ALL">
                All Problem Statements ({teams.length})
              </option>
              {psOptions.map(([ps, count]) => (
                <option key={ps} value={ps}>
                  {ps} ({count} teams)
                </option>
              ))}
            </select>
          </div>

          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search team or GitHub owner..."
              className="w-full sm:w-64 rounded-lg border border-[#334155] bg-[#0f172a] py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
            />
          </div>
        </div>
      </div>

      {/* Responsive Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[#334155] bg-[#0f172a]/70 text-[11px] uppercase tracking-wider text-slate-400">
              <th className="w-10 px-3 py-3 text-center" title="Watchlist">
                Watch
              </th>
              <th className="px-4 py-3">
                <button
                  type="button"
                  onClick={() => handleSort("status")}
                  className="inline-flex items-center gap-1 hover:text-slate-200"
                >
                  Status {renderSortIcon("status")}
                </button>
              </th>
              <th className="px-3 py-3">
                <button
                  type="button"
                  onClick={() => handleSort("ps_id")}
                  className="inline-flex items-center gap-1 hover:text-slate-200"
                >
                  PS_ID {renderSortIcon("ps_id")}
                </button>
              </th>
              <th className="px-3 py-3">
                <button
                  type="button"
                  onClick={() => handleSort("team_name")}
                  className="inline-flex items-center gap-1 hover:text-slate-200"
                >
                  Team &amp; Repository {renderSortIcon("team_name")}
                </button>
              </th>
              <th className="px-3 py-3">
                <button
                  type="button"
                  onClick={() => handleSort("totalCommits")}
                  className="inline-flex items-center gap-1 hover:text-slate-200"
                >
                  Commits {renderSortIcon("totalCommits")}
                </button>
                {" / "}
                <button
                  type="button"
                  onClick={() => handleSort("spikeCount")}
                  className="inline-flex items-center gap-1 hover:text-slate-200"
                >
                  Spikes {renderSortIcon("spikeCount")}
                </button>
              </th>
              <th className="px-3 py-3">
                <button
                  type="button"
                  onClick={() => handleSort("temporalScore")}
                  className="inline-flex items-center gap-1 hover:text-slate-200"
                >
                  Temporal Risk {renderSortIcon("temporalScore")}
                </button>
              </th>
              <th className="px-3 py-3">
                <button
                  type="button"
                  onClick={() => handleSort("createdAt")}
                  className="inline-flex items-center gap-1 hover:text-slate-200"
                >
                  Created At {renderSortIcon("createdAt")}
                </button>
              </th>
              <th className="px-3 py-3">Commit #2 Proof</th>
              <th className="px-3 py-3">Deployment</th>
              <th className="px-3 py-3">Active Flags</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#334155]/70">
            {filteredAndSorted.length === 0 ? (
              <tr>
                <td
                  colSpan={11}
                  className="px-4 py-12 text-center text-sm text-slate-400"
                >
                  {teams.length === 0
                    ? 'No teams loaded yet. Upload a CSV, paste rows, or click "Load Demo Dataset (15 Sample Teams)" above.'
                    : "No teams match the current filters."}
                </td>
              </tr>
            ) : (
              filteredAndSorted.map((team) => {
                const isSelected = selectedTeamId === team.id;
                const isAudited =
                  team.status !== "PENDING" && team.status !== "AUDITING";
                const score =
                  team.temporalAnalysis?.temporalAnomalyScore ?? 0;

                return (
                  <tr
                    key={team.id}
                    onClick={() => onSelectTeam(team)}
                    className={`cursor-pointer transition ${
                      isSelected
                        ? "bg-cyan-500/10"
                        : "hover:bg-slate-800/70"
                    }`}
                  >
                    <td
                      className="px-3 py-3 text-center align-middle"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onToggleWatch(team.id)}
                        title={
                          team.watched
                            ? "Remove from Watchlist"
                            : "Add to Watchlist"
                        }
                        aria-label={
                          team.watched
                            ? `Unwatch ${team.team_name}`
                            : `Watch ${team.team_name}`
                        }
                        className={`rounded p-1 transition ${
                          team.watched
                            ? "text-amber-400 hover:bg-amber-400/10"
                            : "text-slate-600 hover:bg-slate-800 hover:text-amber-300"
                        }`}
                      >
                        <Star
                          className={`h-4 w-4 ${team.watched ? "fill-amber-400" : ""}`}
                        />
                      </button>
                    </td>

                    <td className="px-4 py-3 align-middle">
                      {renderStatusBadge(team)}
                    </td>

                    <td className="px-3 py-3 align-middle">
                      <span className="inline-flex rounded-md border border-slate-600 bg-[#0f172a] px-2 py-0.5 font-mono text-[11px] font-semibold text-cyan-300">
                        {team.ps_id}
                      </span>
                    </td>

                    <td className="px-3 py-3 align-middle">
                      <div className="font-semibold text-slate-100">
                        {team.team_name}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {team.repoMetadata?.fullName || team.repo_url}
                      </div>
                    </td>

                    <td className="px-3 py-3 align-middle font-mono">
                      {isAudited ? (
                        <div className="flex items-center gap-2">
                          <span className="text-slate-200">
                            {team.totalCommits} commits
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                              team.spikeCount >= 2
                                ? "bg-rose-500/20 text-rose-300"
                                : team.spikeCount === 1
                                  ? "bg-amber-500/20 text-amber-300"
                                  : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {team.spikeCount} spike
                            {team.spikeCount === 1 ? "" : "s"}
                          </span>
                        </div>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>

                    <td className="px-3 py-3 align-middle font-mono">
                      {isAudited ? (
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-800">
                            <div
                              className={`h-full rounded-full ${
                                score >= 50
                                  ? "bg-fuchsia-500"
                                  : score >= 20
                                    ? "bg-amber-400"
                                    : "bg-emerald-500"
                              }`}
                              style={{ width: `${Math.max(6, score)}%` }}
                            />
                          </div>
                          <span
                            className={`text-[11px] font-semibold ${
                              score >= 50
                                ? "text-fuchsia-300"
                                : score >= 20
                                  ? "text-amber-300"
                                  : "text-slate-400"
                            }`}
                          >
                            {score}/100
                          </span>
                        </div>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>

                    <td className="px-3 py-3 align-middle font-mono text-[11px] text-slate-300">
                      {formatUtcTimestamp(team.repoMetadata?.createdAt)}
                    </td>

                    <td className="px-3 py-3 align-middle">
                      {!isAudited ? (
                        <span className="text-slate-500">—</span>
                      ) : team.secondCommitProof.passed ? (
                        <span
                          title={`Verified in ${team.secondCommitProof.matchedFile}`}
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Verified
                          {team.secondCommitProof.matchedFile && (
                            <span className="font-mono text-[10px] text-emerald-400/80">
                              ({team.secondCommitProof.matchedFile})
                            </span>
                          )}
                        </span>
                      ) : (
                        <span
                          title={team.secondCommitProof.reason}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-300"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Failed
                        </span>
                      )}
                    </td>

                    <td
                      className="px-3 py-3 align-middle"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {!isAudited ? (
                        <span className="text-slate-500">—</span>
                      ) : team.deployment.url ? (
                        <a
                          href={team.deployment.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-md border border-[#334155] bg-[#0f172a] px-2 py-0.5 text-[11px] font-medium hover:border-cyan-500/50"
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${
                              team.deployment.isLive
                                ? "bg-emerald-400"
                                : "bg-rose-400"
                            }`}
                          />
                          <span
                            className={
                              team.deployment.isLive
                                ? "text-emerald-300"
                                : "text-rose-300"
                            }
                          >
                            {team.deployment.isLive
                              ? `Live ${team.deployment.statusCode ?? 200}`
                              : team.deployment.statusLabel}
                          </span>
                          <ExternalLink className="h-3 w-3 text-slate-400" />
                        </a>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-rose-300">
                          <span className="h-2 w-2 rounded-full bg-rose-400" />
                          No URL
                        </span>
                      )}
                    </td>

                    <td className="px-3 py-3 align-middle">
                      <div className="flex max-w-[260px] flex-wrap gap-1">
                        {team.flags.length === 0 ? (
                          <span className="text-[11px] text-slate-500">
                            {isAudited ? "None" : "—"}
                          </span>
                        ) : (
                          team.flags.map((flag) => {
                            const meta = FLAG_META[flag];
                            const isScriptFlag = SCRIPTED_COMMIT_FLAGS.has(flag);
                            return (
                              <span
                                key={flag}
                                title={meta.description}
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                  isScriptFlag
                                    ? "border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-300"
                                    : meta.severity === "hard"
                                      ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                                      : "border-amber-500/40 bg-amber-500/15 text-amber-300"
                                }`}
                              >
                                {meta.label}
                              </span>
                            );
                          })
                        )}
                      </div>
                    </td>

                    <td
                      className="px-4 py-3 text-right align-middle"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            onQuickMark(
                              team.id,
                              team.override?.decision === "MANUALLY_CLEARED"
                                ? "NONE"
                                : "MANUALLY_CLEARED"
                            )
                          }
                          title="Dynamically mark team as Clean (toggle)"
                          className={`rounded-md border p-1.5 transition ${
                            team.override?.decision === "MANUALLY_CLEARED"
                              ? "border-emerald-500 bg-emerald-500/20 text-emerald-300"
                              : "border-[#334155] bg-[#0f172a] text-slate-400 hover:border-emerald-500/50 hover:text-emerald-300"
                          }`}
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onQuickMark(
                              team.id,
                              team.override?.decision === "CONFIRMED_DISQUALIFIED"
                                ? "NONE"
                                : "CONFIRMED_DISQUALIFIED"
                            )
                          }
                          title="Dynamically mark team as Flagged / DQ (toggle)"
                          className={`rounded-md border p-1.5 transition ${
                            team.override?.decision === "CONFIRMED_DISQUALIFIED"
                              ? "border-rose-500 bg-rose-500/20 text-rose-300"
                              : "border-[#334155] bg-[#0f172a] text-slate-400 hover:border-rose-500/50 hover:text-rose-300"
                          }`}
                        >
                          <ShieldBan className="h-3.5 w-3.5" />
                        </button>
                        {team.override?.decision &&
                          team.override.decision !== "NONE" && (
                            <button
                              type="button"
                              onClick={() => onQuickMark(team.id, "NONE")}
                              title="Reset to automated verdict"
                              className="rounded-md border border-[#334155] bg-[#0f172a] p-1.5 text-slate-400 hover:text-white"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() => onSelectTeam(team)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#334155] bg-[#0f172a] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-cyan-500/50 hover:text-cyan-300"
                        >
                          <Eye className="h-3 w-3" />
                          Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() => onRerunTeam(team)}
                          disabled={auditingTeamIds.has(team.id)}
                          title="Re-run audit for this team"
                          className="rounded-md border border-[#334155] bg-[#0f172a] p-1.5 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-40"
                        >
                          <RotateCw
                            className={`h-3.5 w-3.5 ${
                              auditingTeamIds.has(team.id) ? "animate-spin" : ""
                            }`}
                          />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
