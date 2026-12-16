"use client";

import React from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Globe,
  ShieldAlert,
  Users,
} from "lucide-react";
import { getEffectiveStatus } from "@/lib/rules";
import { TeamAuditResult } from "@/lib/types";

interface KpiCardsProps {
  teams: TeamAuditResult[];
}

export function KpiCards({ teams }: KpiCardsProps) {
  const auditedTeams = teams.filter(
    (t) => t.status !== "PENDING" && t.status !== "AUDITING"
  );
  const totalAudited = auditedTeams.length;
  const cleanCount = auditedTeams.filter(
    (t) => getEffectiveStatus(t) === "CLEAN"
  ).length;
  const warningCount = auditedTeams.filter(
    (t) => getEffectiveStatus(t) === "WARNING"
  ).length;
  const flaggedCount = auditedTeams.filter(
    (t) => getEffectiveStatus(t) === "FLAGGED"
  ).length;
  const scriptedCount = auditedTeams.filter(
    (t) => t.temporalAnalysis?.scriptedCommitSuspect
  ).length;
  const liveCount = auditedTeams.filter((t) => t.deployment.isLive).length;

  const cleanPct =
    totalAudited > 0 ? Math.round((cleanCount / totalAudited) * 100) : 0;

  return (
    <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {/* Total Audited */}
      <div className="rounded-xl border border-[#334155] bg-[#1e293b] p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-400">
            Total Audited
          </span>
          <Users className="h-4 w-4 text-cyan-400" />
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-mono text-2xl font-bold text-slate-50">
            {totalAudited}
          </span>
          {teams.length > totalAudited && (
            <span className="font-mono text-xs text-slate-400">
              / {teams.length}
            </span>
          )}
        </div>
      </div>

      {/* Clean Teams */}
      <div className="rounded-xl border border-emerald-500/30 bg-[#1e293b] p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-emerald-300">
            Clean Teams
          </span>
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-mono text-2xl font-bold text-emerald-400">
            {cleanCount}
          </span>
          <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-xs font-semibold text-emerald-300">
            {cleanPct}%
          </span>
        </div>
      </div>

      {/* Warnings / Strike 1 */}
      <div className="rounded-xl border border-amber-500/30 bg-[#1e293b] p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-amber-300">
            Warnings (Strike 1)
          </span>
          <AlertTriangle className="h-4 w-4 text-amber-400" />
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-mono text-2xl font-bold text-amber-400">
            {warningCount}
          </span>
          <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
            REVIEW
          </span>
        </div>
      </div>

      {/* Flagged / Disqualified */}
      <div className="rounded-xl border border-rose-500/30 bg-[#1e293b] p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-rose-300">
            Flagged / DQ
          </span>
          <ShieldAlert className="h-4 w-4 text-rose-400" />
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-mono text-2xl font-bold text-rose-400">
            {flaggedCount}
          </span>
          <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
            HARD FLAG
          </span>
        </div>
      </div>

      {/* Scripted-Commit Suspects */}
      <div className="rounded-xl border border-fuchsia-500/30 bg-[#1e293b] p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-fuchsia-300">
            Scripted Suspects
          </span>
          <Bot className="h-4 w-4 text-fuchsia-400" />
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-mono text-2xl font-bold text-fuchsia-400">
            {scriptedCount}
          </span>
          <span className="rounded-full border border-fuchsia-500/40 bg-fuchsia-500/15 px-2 py-0.5 text-[11px] font-semibold text-fuchsia-300">
            BYPASS
          </span>
        </div>
      </div>

      {/* Live Deployments */}
      <div className="rounded-xl border border-[#334155] bg-[#1e293b] p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-400">
            Live Deployments
          </span>
          <Globe className="h-4 w-4 text-cyan-400" />
        </div>
        <div className="mt-2 flex items-baseline gap-1.5">
          <span className="font-mono text-2xl font-bold text-cyan-300">
            {liveCount}
          </span>
          <span className="font-mono text-sm text-slate-400">
            / {totalAudited || teams.length}
          </span>
        </div>
      </div>
    </section>
  );
}
