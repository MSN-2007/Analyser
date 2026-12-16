"use client";

import React, { useState } from "react";
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Sliders,
} from "lucide-react";
import { AuditConfig, RateLimitInfo } from "@/lib/types";
import {
  datetimeLocalToIsoUtc,
  formatUtcTimestamp,
  isoToDatetimeLocalValue,
} from "@/lib/format";

interface ConfigDrawerProps {
  config: AuditConfig;
  teamCount: number;
  onChange: (next: AuditConfig) => void;
  rateLimit: RateLimitInfo | null;
  rateLimitLoading: boolean;
  onRefreshRateLimit: () => void;
}

export function ConfigDrawer({
  config,
  teamCount,
  onChange,
  rateLimit,
  rateLimitLoading,
  onRefreshRateLimit,
}: ConfigDrawerProps) {
  const [isOpen, setIsOpen] = useState(true);
  const [showToken, setShowToken] = useState(false);

  const localDatetimeVal = isoToDatetimeLocalValue(config.eventStartTime);

  const rateColor = !rateLimit
    ? "text-slate-400 border-slate-700 bg-slate-900/60"
    : rateLimit.remaining > 1000
      ? "text-emerald-300 border-emerald-500/30 bg-emerald-500/10"
      : rateLimit.remaining > 100
        ? "text-amber-300 border-amber-500/30 bg-amber-500/10"
        : "text-rose-300 border-rose-500/30 bg-rose-500/10";

  return (
    <section className="rounded-xl border border-[#334155] bg-[#1e293b] shadow-lg shadow-black/20">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          className="flex items-center gap-2.5 text-left group"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-400">
            <Settings2 className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-100">
                Configurable Event Rulebook &amp; GitHub Auth
              </h2>
              {isOpen ? (
                <ChevronUp className="h-4 w-4 text-slate-400 group-hover:text-slate-200" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400 group-hover:text-slate-200" />
              )}
            </div>
            <p className="text-xs text-slate-400">
              Kickoff:{" "}
              <span className="font-mono text-slate-300">
                {formatUtcTimestamp(config.eventStartTime)}
              </span>
              {" · "}Commit #1{" "}
              <span className="font-mono text-slate-300">
                {config.firstCommitMaxLines.toLocaleString()}
              </span>
              {" · "}Spike{" "}
              <span className="font-mono text-slate-300">
                {config.subsequentMaxLines.toLocaleString()}
              </span>
              {" · "}Velocity{" "}
              <span className="font-mono text-slate-300">
                {config.rollingWindowMaxLines.toLocaleString()}
              </span>{" "}
              lines /{" "}
              <span className="font-mono text-slate-300">
                {config.rollingWindowMinutes}m
              </span>
              {" · "}Strikes{" "}
              <span className="font-mono text-slate-300">
                {config.strikesToFlag}
              </span>
            </p>
          </div>
        </button>

        <div className="flex items-center gap-2">
          <div
            className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium ${rateColor}`}
            title={
              rateLimit
                ? `Resets at ${formatUtcTimestamp(rateLimit.resetAt)}`
                : "Check GitHub API rate limit"
            }
          >
            <span
              className={`h-2 w-2 rounded-full ${
                rateLimit?.authenticated ? "bg-emerald-400" : "bg-amber-400"
              }`}
            />
            {rateLimit ? (
              <span className="font-mono">
                {rateLimit.remaining.toLocaleString()} /{" "}
                {rateLimit.limit.toLocaleString()} req left
              </span>
            ) : (
              <span>Rate limit unknown</span>
            )}
            <button
              type="button"
              onClick={onRefreshRateLimit}
              disabled={rateLimitLoading}
              className="ml-1 rounded p-0.5 text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-50"
              title="Refresh GitHub API rate limit"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${rateLimitLoading ? "animate-spin" : ""}`}
              />
            </button>
          </div>
        </div>
      </div>

      {isOpen && (
        <div className="border-t border-[#334155] px-4 py-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-6">
            {/* GitHub PAT */}
            <div className="lg:col-span-2">
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300">
                <KeyRound className="h-3.5 w-3.5 text-cyan-400" />
                GitHub Personal Access Token (PAT)
              </label>
              <div className="relative flex items-center">
                <input
                  type={showToken ? "text" : "password"}
                  value={config.githubToken}
                  onChange={(e) =>
                    onChange({ ...config, githubToken: e.target.value })
                  }
                  placeholder="ghp_... (optional if set in .env; unlocks 5,000 req/hr)"
                  className="w-full rounded-lg border border-[#334155] bg-[#0f172a] py-2 pl-3 pr-10 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  className="absolute right-2.5 text-slate-400 hover:text-slate-200"
                  aria-label={showToken ? "Hide token" : "Show token"}
                >
                  {showToken ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                {teamCount > 0
                  ? `Stored locally in browser. Unlocks 5,000 req/hr for your ${teamCount} queued team${teamCount === 1 ? "" : "s"}.`
                  : "Stored locally in browser. Unlocks 5,000 req/hr for large multi-team batches."}
              </p>
            </div>

            {/* Event Kickoff Date & Time */}
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300">
                <Clock className="h-3.5 w-3.5 text-cyan-400" />
                Event Kickoff (→ UTC)
              </label>
              <input
                type="datetime-local"
                value={localDatetimeVal}
                onChange={(e) => {
                  if (!e.target.value) return;
                  onChange({
                    ...config,
                    eventStartTime: datetimeLocalToIsoUtc(e.target.value),
                  });
                }}
                className="w-full rounded-lg border border-[#334155] bg-[#0f172a] px-2.5 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
              />
              <p className="mt-1 font-mono text-[11px] text-cyan-400/90">
                {formatUtcTimestamp(config.eventStartTime)}
              </p>
            </div>

            {/* Commit #1 Max & Subsequent Spike Limit */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1.5 flex items-center gap-1 text-xs font-medium text-slate-300">
                  <Sliders className="h-3.5 w-3.5 text-cyan-400" />
                  Commit #1 Max
                </label>
                <input
                  type="number"
                  min={100}
                  step={100}
                  value={config.firstCommitMaxLines}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      firstCommitMaxLines: Math.max(
                        1,
                        Number(e.target.value) || 2500
                      ),
                    })
                  }
                  className="w-full rounded-lg border border-[#334155] bg-[#0f172a] px-2.5 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                />
                <p className="mt-1 text-[11px] text-slate-400">AI scaffold</p>
              </div>
              <div>
                <label className="mb-1.5 flex items-center gap-1 text-xs font-medium text-slate-300">
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                  Spike Limit
                </label>
                <input
                  type="number"
                  min={100}
                  step={50}
                  value={config.subsequentMaxLines}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      subsequentMaxLines: Math.max(
                        1,
                        Number(e.target.value) || 1200
                      ),
                    })
                  }
                  className="w-full rounded-lg border border-[#334155] bg-[#0f172a] px-2.5 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                />
                <p className="mt-1 text-[11px] text-slate-400">Per commit #2+</p>
              </div>
            </div>

            {/* Rolling Time-Window Velocity Limit */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1.5 flex items-center gap-1 text-xs font-medium text-slate-300">
                  <Activity className="h-3.5 w-3.5 text-fuchsia-400" />
                  Window (min)
                </label>
                <input
                  type="number"
                  min={5}
                  max={180}
                  step={5}
                  value={config.rollingWindowMinutes}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      rollingWindowMinutes: Math.max(
                        1,
                        Number(e.target.value) || 20
                      ),
                    })
                  }
                  className="w-full rounded-lg border border-[#334155] bg-[#0f172a] px-2.5 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                />
                <p className="mt-1 text-[11px] text-slate-400">Anti-split</p>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Velocity Max
                </label>
                <input
                  type="number"
                  min={500}
                  step={100}
                  value={config.rollingWindowMaxLines}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      rollingWindowMaxLines: Math.max(
                        100,
                        Number(e.target.value) || 2500
                      ),
                    })
                  }
                  className="w-full rounded-lg border border-[#334155] bg-[#0f172a] px-2.5 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                />
                <p className="mt-1 text-[11px] text-slate-400">Lines/window</p>
              </div>
            </div>

            {/* Strikes to Flag */}
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Strikes to Flag
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={config.strikesToFlag}
                onChange={(e) =>
                  onChange({
                    ...config,
                    strikesToFlag: Math.max(1, Number(e.target.value) || 2),
                  })
                }
                className="w-full rounded-lg border border-[#334155] bg-[#0f172a] px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Default: 2 spikes
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
