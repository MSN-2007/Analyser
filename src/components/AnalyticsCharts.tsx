"use client";

import React, { useMemo, useState } from "react";
import { BarChart3, Eye } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { getEffectiveStatus } from "@/lib/rules";
import { TeamAuditResult } from "@/lib/types";

interface AnalyticsChartsProps {
  teams: TeamAuditResult[];
  onSelectTeam: (team: TeamAuditResult) => void;
}

const STATUS_COLORS = {
  Clean: "#10b981",
  Warning: "#f59e0b",
  Flagged: "#f43f5e",
  Pending: "#64748b",
};

export function AnalyticsCharts({ teams, onSelectTeam }: AnalyticsChartsProps) {
  const [scope, setScope] = useState<"ALL" | "WATCHED">("ALL");

  const watchedCount = useMemo(
    () => teams.filter((t) => Boolean(t.watched)).length,
    [teams]
  );

  const scopedTeams = useMemo(() => {
    if (scope === "WATCHED" && watchedCount > 0) {
      return teams.filter((t) => Boolean(t.watched));
    }
    return teams;
  }, [teams, scope, watchedCount]);

  const statusDistribution = useMemo(() => {
    let clean = 0;
    let warning = 0;
    let flagged = 0;
    let pending = 0;

    for (const t of scopedTeams) {
      const eff = getEffectiveStatus(t);
      if (eff === "CLEAN") clean += 1;
      else if (eff === "WARNING") warning += 1;
      else if (eff === "FLAGGED") flagged += 1;
      else pending += 1;
    }

    return [
      { name: "Clean", value: clean, color: STATUS_COLORS.Clean },
      { name: "Warning", value: warning, color: STATUS_COLORS.Warning },
      { name: "Flagged", value: flagged, color: STATUS_COLORS.Flagged },
      { name: "Pending", value: pending, color: STATUS_COLORS.Pending },
    ].filter((d) => d.value > 0);
  }, [scopedTeams]);

  const psBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { ps_id: string; Clean: number; Warning: number; Flagged: number }
    >();
    for (const t of scopedTeams) {
      const entry = map.get(t.ps_id) ?? {
        ps_id: t.ps_id,
        Clean: 0,
        Warning: 0,
        Flagged: 0,
      };
      const eff = getEffectiveStatus(t);
      if (eff === "CLEAN") entry.Clean += 1;
      else if (eff === "WARNING") entry.Warning += 1;
      else if (eff === "FLAGGED") entry.Flagged += 1;
      map.set(t.ps_id, entry);
    }
    return Array.from(map.values()).sort((a, b) =>
      a.ps_id.localeCompare(b.ps_id)
    );
  }, [scopedTeams]);

  const riskSeries = useMemo(() => {
    return [...scopedTeams]
      .filter((t) => t.status !== "PENDING" && t.status !== "AUDITING")
      .sort((a, b) => {
        const scoreDiff =
          (b.temporalAnalysis?.temporalAnomalyScore ?? 0) -
          (a.temporalAnalysis?.temporalAnomalyScore ?? 0);
        if (scoreDiff !== 0) return scoreDiff;
        return b.spikeCount - a.spikeCount;
      })
      .slice(0, 10)
      .map((t) => ({
        id: t.id,
        team:
          t.team_name.length > 14
            ? `${t.team_name.slice(0, 13)}…`
            : t.team_name,
        fullName: t.team_name,
        score: t.temporalAnalysis?.temporalAnomalyScore ?? 0,
        spikes: t.spikeCount,
        commits: t.totalCommits,
        status: getEffectiveStatus(t),
        raw: t,
      }));
  }, [scopedTeams]);

  if (teams.length === 0) return null;

  return (
    <section className="rounded-xl border border-[#334155] bg-[#1e293b] p-4 shadow-lg shadow-black/20">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#334155] pb-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            Live Telemetry &amp; Risk Graphs
          </h2>
          <span className="rounded-full border border-[#334155] bg-[#0f172a] px-2 py-0.5 font-mono text-[11px] text-slate-300">
            {scopedTeams.length} team{scopedTeams.length === 1 ? "" : "s"} in view
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setScope("ALL")}
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              scope === "ALL" || watchedCount === 0
                ? "border-cyan-500/50 bg-cyan-500/15 text-cyan-200"
                : "border-[#334155] bg-[#0f172a] text-slate-300 hover:text-white"
            }`}
          >
            All Teams ({teams.length})
          </button>
          <button
            type="button"
            onClick={() => setScope("WATCHED")}
            disabled={watchedCount === 0}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
              scope === "WATCHED" && watchedCount > 0
                ? "border-amber-500/50 bg-amber-500/15 text-amber-200"
                : "border-[#334155] bg-[#0f172a] text-slate-300 hover:text-white"
            }`}
          >
            <Eye className="h-3 w-3" />
            Watched List ({watchedCount})
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 1. Status Breakdown Donut */}
        <div className="rounded-lg border border-[#334155] bg-[#0f172a]/80 p-3 lg:col-span-3">
          <div className="mb-1 text-xs font-semibold text-slate-200">
            Status Breakdown
          </div>
          <p className="mb-2 text-[11px] text-slate-400">
            Updates live as audits or marks change
          </p>
          <div className="h-52 w-full">
            {statusDistribution.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-500">
                No data
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusDistribution}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="46%"
                    innerRadius={42}
                    outerRadius={68}
                    paddingAngle={3}
                  >
                    {statusDistribution.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0f172a",
                      borderColor: "#334155",
                      borderRadius: "8px",
                      fontSize: "12px",
                      color: "#f8fafc",
                    }}
                  />
                  <Legend
                    verticalAlign="bottom"
                    iconSize={8}
                    wrapperStyle={{ fontSize: "11px", color: "#cbd5e1" }}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* 2. Problem Statement Stacked Bar Chart */}
        <div className="rounded-lg border border-[#334155] bg-[#0f172a]/80 p-3 lg:col-span-4">
          <div className="mb-1 text-xs font-semibold text-slate-200">
            Health by Problem Statement (PS_ID)
          </div>
          <p className="mb-2 text-[11px] text-slate-400">
            Clean, Warning, and Flagged distribution per track
          </p>
          <div className="h-52 w-full">
            {psBreakdown.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-500">
                No problem statements yet
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={psBreakdown}
                  margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#334155"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="ps_id"
                    stroke="#94a3b8"
                    tick={{ fill: "#94a3b8", fontSize: 10 }}
                  />
                  <YAxis
                    allowDecimals={false}
                    stroke="#94a3b8"
                    tick={{ fill: "#94a3b8", fontSize: 10 }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0f172a",
                      borderColor: "#334155",
                      borderRadius: "8px",
                      fontSize: "12px",
                      color: "#f8fafc",
                    }}
                  />
                  <Legend
                    iconSize={8}
                    wrapperStyle={{ fontSize: "11px", color: "#cbd5e1" }}
                  />
                  <Bar
                    dataKey="Clean"
                    stackId="a"
                    fill={STATUS_COLORS.Clean}
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="Warning"
                    stackId="a"
                    fill={STATUS_COLORS.Warning}
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="Flagged"
                    stackId="a"
                    fill={STATUS_COLORS.Flagged}
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* 3. Top Temporal Anomaly / Risk Teams (Clickable Drill-Down) */}
        <div className="rounded-lg border border-[#334155] bg-[#0f172a]/80 p-3 lg:col-span-5">
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-200">
              Temporal Risk Monitor (Top 10 Audited)
            </span>
            <span className="text-[10px] text-cyan-400">
              Click a bar to inspect team
            </span>
          </div>
          <p className="mb-2 text-[11px] text-slate-400">
            Temporal Anomaly Score (0–100) · Suspect threshold at 45
          </p>
          <div className="h-52 w-full">
            {riskSeries.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-500">
                Run an audit to populate temporal risk graphs
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={riskSeries}
                  margin={{ top: 8, right: 10, left: -18, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#334155"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="team"
                    stroke="#94a3b8"
                    tick={{ fill: "#94a3b8", fontSize: 10 }}
                  />
                  <YAxis
                    domain={[0, 100]}
                    stroke="#94a3b8"
                    tick={{ fill: "#94a3b8", fontSize: 10 }}
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(51, 65, 85, 0.35)" }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const d = payload[0].payload as (typeof riskSeries)[number];
                      return (
                        <div className="rounded-lg border border-[#334155] bg-[#0f172a] p-2.5 text-xs shadow-xl">
                          <div className="font-semibold text-slate-100">
                            {d.fullName}
                          </div>
                          <div className="mt-1 space-y-0.5 font-mono text-[11px]">
                            <div className="text-fuchsia-300">
                              Anomaly Score: {d.score}/100
                            </div>
                            <div className="text-amber-300">
                              Spikes: {d.spikes} · Commits: {d.commits}
                            </div>
                            <div className="text-slate-300">
                              Status: {d.status}
                            </div>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <ReferenceLine
                    y={45}
                    stroke="#d946ef"
                    strokeDasharray="5 4"
                    strokeWidth={1.5}
                  />
                  <Bar
                    dataKey="score"
                    radius={[4, 4, 0, 0]}
                    className="cursor-pointer"
                    onClick={(data) => {
                      const entry = data as unknown as { raw?: TeamAuditResult };
                      if (entry?.raw) onSelectTeam(entry.raw);
                    }}
                  >
                    {riskSeries.map((entry) => (
                      <Cell
                        key={entry.id}
                        fill={
                          entry.score >= 45
                            ? "#d946ef"
                            : entry.status === "FLAGGED"
                              ? "#f43f5e"
                              : entry.status === "WARNING"
                                ? "#f59e0b"
                                : "#38bdf8"
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
