"use client";

import React, { useRef, useState } from "react";
import {
  Eye,
  FileSpreadsheet,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import { parseTeamsCsvOrTsv } from "@/lib/csv";
import { TeamInput } from "@/lib/types";

interface BulkIngestionPanelProps {
  teamCount: number;
  watchedCount: number;
  flaggedOrPendingCount: number;
  isAuditing: boolean;
  auditProgress: { completed: number; total: number };
  autoRefreshSeconds: number;
  autoMonitorScope: "WATCHED" | "ALL";
  lastMonitoredAt: string | null;
  onAddTeams: (inputs: TeamInput[]) => void;
  onLoadDemo: () => void;
  onRunAll: () => void;
  onRunWatched: () => void;
  onRunFlaggedOrPending: () => void;
  onChangeAutoRefreshSeconds: (seconds: number) => void;
  onChangeAutoMonitorScope: (scope: "WATCHED" | "ALL") => void;
  onCancelAudit: () => void;
  onClearAll: () => void;
}

export function BulkIngestionPanel({
  teamCount,
  watchedCount,
  flaggedOrPendingCount,
  isAuditing,
  auditProgress,
  autoRefreshSeconds,
  autoMonitorScope,
  lastMonitoredAt,
  onAddTeams,
  onLoadDemo,
  onRunAll,
  onRunWatched,
  onRunFlaggedOrPending,
  onChangeAutoRefreshSeconds,
  onChangeAutoMonitorScope,
  onCancelAudit,
  onClearAll,
}: BulkIngestionPanelProps) {
  const [activeTab, setActiveTab] = useState<"csv" | "single">("csv");
  const [pasteText, setPasteText] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [ingestFeedback, setIngestFeedback] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Single Team Quick-Add state
  const [teamName, setTeamName] = useState("");
  const [psId, setPsId] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [deployedUrl, setDeployedUrl] = useState("");

  const handleImportText = (raw: string, sourceLabel: string) => {
    const parsed = parseTeamsCsvOrTsv(raw);
    if (parsed.length === 0) {
      setIngestFeedback(
        "No valid rows found. Expected columns: team_name, ps_id, repo_url, deployed_url"
      );
      return;
    }
    onAddTeams(parsed);
    setPasteText("");
    setIngestFeedback(`Imported ${parsed.length} team(s) from ${sourceLabel}.`);
  };

  const handleFile = async (file: File) => {
    const text = await file.text();
    handleImportText(text, file.name);
  };

  const handleSingleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamName.trim() || !repoUrl.trim()) return;
    onAddTeams([
      {
        id: `team-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        team_name: teamName.trim(),
        ps_id: psId.trim() || "UNASSIGNED",
        repo_url: repoUrl.trim(),
        deployed_url: deployedUrl.trim(),
      },
    ]);
    setIngestFeedback(`Added team "${teamName.trim()}".`);
    setTeamName("");
    setPsId("");
    setRepoUrl("");
    setDeployedUrl("");
  };

  const pct =
    auditProgress.total > 0
      ? Math.round((auditProgress.completed / auditProgress.total) * 100)
      : 0;

  return (
    <section className="rounded-xl border border-[#334155] bg-[#1e293b] p-4 shadow-lg shadow-black/20">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#334155] pb-3">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            Team Ingestion &amp; Batch Audit Runner
          </h2>
          <span className="rounded-full border border-[#334155] bg-[#0f172a] px-2 py-0.5 font-mono text-xs text-slate-300">
            {teamCount} queued
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onLoadDemo}
            disabled={isAuditing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/25 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5 text-indigo-300" />
            Load Demo Dataset (15 Sample Teams)
          </button>

          {teamCount > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              disabled={isAuditing}
              className="inline-flex items-center gap-1 rounded-lg border border-[#334155] bg-[#0f172a] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-rose-500/50 hover:text-rose-300 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Mode Tabs + Ingestion Forms */}
      <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <div className="mb-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("csv")}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                activeTab === "csv"
                  ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                  : "bg-[#0f172a] text-slate-400 border border-[#334155] hover:text-slate-200"
              }`}
            >
              CSV Upload / Google Sheets Paste
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("single")}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                activeTab === "single"
                  ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                  : "bg-[#0f172a] text-slate-400 border border-[#334155] hover:text-slate-200"
              }`}
            >
              Single Team Quick-Add
            </button>
          </div>

          {activeTab === "csv" ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleFile(file);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`sm:col-span-2 flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed p-4 text-center transition ${
                  isDragging
                    ? "border-cyan-400 bg-cyan-500/10"
                    : "border-[#334155] bg-[#0f172a]/80 hover:border-cyan-500/50"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.tsv,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFile(file);
                    e.target.value = "";
                  }}
                />
                <Upload className="mb-2 h-5 w-5 text-cyan-400" />
                <p className="text-xs font-medium text-slate-200">
                  Drop <span className="font-mono text-cyan-300">teams.csv</span> or click
                </p>
                <p className="mt-1 text-[11px] text-slate-400">
                  team_name, ps_id, repo_url, deployed_url
                </p>
              </div>

              {/* Paste Box */}
              <div className="sm:col-span-3 flex flex-col gap-2">
                <textarea
                  rows={3}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={
                    "Paste CSV or Google Sheets rows (tab or comma separated):\nNeuralPulse, PS-AI-01, https://github.com/org/repo, https://app.vercel.app"
                  }
                  className="w-full rounded-lg border border-[#334155] bg-[#0f172a] p-2.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">
                    {ingestFeedback ??
                      (teamCount > 0
                        ? `${teamCount} participating team${teamCount === 1 ? "" : "s"} queued — processed via 5 concurrent workers.`
                        : "Upload or paste any number of teams — processed via 5 concurrent workers.")}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleImportText(pasteText, "pasted rows")}
                    disabled={!pasteText.trim()}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#334155] bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:border-cyan-500/50 hover:bg-slate-700 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5 text-cyan-400" />
                    Add Rows
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleSingleSubmit}
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-12"
            >
              <input
                type="text"
                required
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="Team Name *"
                className="sm:col-span-3 rounded-lg border border-[#334155] bg-[#0f172a] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <input
                type="text"
                value={psId}
                onChange={(e) => setPsId(e.target.value)}
                placeholder="PS_ID (e.g. PS-AI-01)"
                className="sm:col-span-2 rounded-lg border border-[#334155] bg-[#0f172a] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <input
                type="text"
                required
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                placeholder="GitHub Repo URL *"
                className="sm:col-span-4 rounded-lg border border-[#334155] bg-[#0f172a] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <input
                type="text"
                value={deployedUrl}
                onChange={(e) => setDeployedUrl(e.target.value)}
                placeholder="Live Deployed URL"
                className="sm:col-span-3 rounded-lg border border-[#334155] bg-[#0f172a] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <div className="sm:col-span-12 flex items-center justify-between">
                <span className="text-[11px] text-slate-400">
                  {ingestFeedback ?? "Add a single team to test or audit immediately."}
                </span>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Team
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Batch Runner Controls */}
        <div className="flex flex-col justify-between rounded-lg border border-[#334155] bg-[#0f172a]/90 p-3.5 lg:col-span-4">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Batch Audit Engine
              </span>
              <span className="font-mono text-[11px] text-cyan-400">
                5 workers
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Fetches GitHub metadata, Commit #2 identity proof, AI-adjusted source spikes, and live deployment status.
            </p>
          </div>

          <div className="mt-3 space-y-2.5">
            {isAuditing && (
              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-medium text-cyan-300">
                    Auditing {auditProgress.completed} / {auditProgress.total} teams...
                  </span>
                  <span className="font-mono text-slate-300">{pct}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {!isAuditing ? (
                <>
                  <button
                    type="button"
                    onClick={onRunAll}
                    disabled={teamCount === 0}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Run All ({teamCount})
                  </button>
                  {watchedCount > 0 && (
                    <button
                      type="button"
                      onClick={onRunWatched}
                      title="Audit only repos in your Watchlist"
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Watchlist ({watchedCount})
                    </button>
                  )}
                  {flaggedOrPendingCount > 0 && (
                    <button
                      type="button"
                      onClick={onRunFlaggedOrPending}
                      title="Re-audit only Pending, Warning, or Flagged teams"
                      className="inline-flex items-center gap-1 rounded-lg border border-[#334155] bg-[#1e293b] px-2.5 py-2 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Re-run ({flaggedOrPendingCount})
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={onCancelAudit}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/50 bg-rose-500/20 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/30"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stop Batch Audit
                </button>
              )}
            </div>

            {/* Live Auto-Monitor Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#334155] bg-[#1e293b]/70 px-2.5 py-1.5 text-[11px]">
              <div className="flex items-center gap-1.5 text-slate-300">
                <Radio
                  className={`h-3.5 w-3.5 ${
                    autoRefreshSeconds > 0
                      ? "animate-pulse text-emerald-400"
                      : "text-slate-500"
                  }`}
                />
                <span className="font-medium">Live Monitor:</span>
              </div>
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Live monitor scope"
                  value={autoMonitorScope}
                  onChange={(e) =>
                    onChangeAutoMonitorScope(
                      e.target.value as "WATCHED" | "ALL"
                    )
                  }
                  className="rounded border border-[#334155] bg-[#0f172a] px-1.5 py-0.5 text-[11px] text-slate-200 focus:border-cyan-500 focus:outline-none"
                >
                  <option value="WATCHED">
                    Watched ({watchedCount})
                  </option>
                  <option value="ALL">All ({teamCount})</option>
                </select>
                <select
                  aria-label="Live monitor interval"
                  value={autoRefreshSeconds}
                  onChange={(e) =>
                    onChangeAutoRefreshSeconds(Number(e.target.value))
                  }
                  className="rounded border border-[#334155] bg-[#0f172a] px-1.5 py-0.5 font-mono text-[11px] text-slate-200 focus:border-cyan-500 focus:outline-none"
                >
                  <option value={0}>Off</option>
                  <option value={30}>30s</option>
                  <option value={60}>60s</option>
                  <option value={300}>5m</option>
                </select>
              </div>
              {lastMonitoredAt && (
                <div className="w-full font-mono text-[10px] text-slate-400">
                  Last run:{" "}
                  {new Date(lastMonitoredAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
