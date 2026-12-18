"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  FileJson,
  FileSpreadsheet,
  Printer,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { AnalyticsCharts } from "@/components/AnalyticsCharts";
import { AuditTable } from "@/components/AuditTable";
import { BulkIngestionPanel } from "@/components/BulkIngestionPanel";
import { ConfigDrawer } from "@/components/ConfigDrawer";
import { ForensicDrawer } from "@/components/ForensicDrawer";
import { KpiCards } from "@/components/KpiCards";
import { PrintJudgeSheet, PrintMode } from "@/components/PrintJudgeSheet";
import { buildAuditCsv } from "@/lib/csv";
import { createDemoDataset, DEFAULT_CONFIG } from "@/lib/demo-data";
import {
  applyCrossTeamDuplicateDetection,
  classifyTeamStatus,
  createEmptyTemporalAnalysis,
  evaluateCommitSpikes,
  evaluateTemporalAndAntiBypass,
  getEffectiveStatus,
  getRiskPriorityRank,
} from "@/lib/rules";
import {
  AuditConfig,
  AuditFlag,
  AuditStreamEvent,
  OverrideDecision,
  RateLimitInfo,
  SCRIPTED_COMMIT_FLAGS,
  TeamAuditResult,
  TeamInput,
} from "@/lib/types";

const LS_TEAMS_KEY = "analyser_teams_v1";
const LS_CONFIG_KEY = "analyser_config_v1";

function createPendingTeam(input: TeamInput): TeamAuditResult {
  return {
    ...input,
    status: "PENDING",
    flags: [],
    repoMetadata: null,
    commits: [],
    totalCommits: 0,
    spikeCount: 0,
    temporalAnalysis: createEmptyTemporalAnalysis(
      DEFAULT_CONFIG.rollingWindowMinutes
    ),
    secondCommitProof: {
      checked: false,
      passed: false,
      matchedFile: null,
      candidateFiles: [],
      snippet: null,
      matchedTeamName: false,
      matchedPsId: false,
      reason: "Pending audit",
    },
    deployment: {
      url: input.deployed_url,
      checkedAt: null,
      statusCode: null,
      statusLabel: "Pending",
      isLive: false,
      responseTimeMs: null,
    },
    duplicateWith: [],
    auditedAt: null,
    override: { decision: "NONE", notes: "", updatedAt: null },
  };
}

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function HomePage() {
  const [config, setConfig] = useState<AuditConfig>(DEFAULT_CONFIG);
  const [teams, setTeams] = useState<TeamAuditResult[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const [rateLimit, setRateLimit] = useState<RateLimitInfo | null>(null);
  const [rateLimitLoading, setRateLimitLoading] = useState(false);

  const [isAuditing, setIsAuditing] = useState(false);
  const [auditProgress, setAuditProgress] = useState({ completed: 0, total: 0 });
  const [auditingTeamIds, setAuditingTeamIds] = useState<Set<string>>(
    new Set()
  );

  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [printMode, setPrintMode] = useState<PrintMode>("FLAGGED_ONLY");
  const [showPrintMenu, setShowPrintMenu] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [autoRefreshSeconds, setAutoRefreshSeconds] = useState(0);
  const [autoMonitorScope, setAutoMonitorScope] = useState<"WATCHED" | "ALL">(
    "WATCHED"
  );
  const [lastMonitoredAt, setLastMonitoredAt] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const jsonImportRef = useRef<HTMLInputElement>(null);

  // Hydrate from localStorage, fallback to server .data/analyser-state.json
  useEffect(() => {
    let mounted = true;
    async function hydrate() {
      let loadedTeams: TeamAuditResult[] | null = null;
      let loadedConfig: AuditConfig | null = null;

      try {
        const lsConfig =
          localStorage.getItem(LS_CONFIG_KEY) ??
          localStorage.getItem("hackaudit_config_v1");
        if (lsConfig) loadedConfig = JSON.parse(lsConfig) as AuditConfig;
        const lsTeams =
          localStorage.getItem(LS_TEAMS_KEY) ??
          localStorage.getItem("hackaudit_teams_v1");
        if (lsTeams) loadedTeams = JSON.parse(lsTeams) as TeamAuditResult[];
      } catch {
        // ignore storage parse error
      }

      if (!loadedTeams) {
        try {
          const res = await fetch("/api/state", { cache: "no-store" });
          if (res.ok) {
            const data = (await res.json()) as {
              teams?: TeamAuditResult[] | null;
              config?: AuditConfig | null;
            };
            if (data.teams && Array.isArray(data.teams)) {
              loadedTeams = data.teams;
            }
            if (data.config) {
              loadedConfig = data.config;
            }
          }
        } catch {
          // ignore
        }
      }

      if (!mounted) return;
      if (loadedConfig) {
        setConfig({ ...DEFAULT_CONFIG, ...loadedConfig });
      }
      if (loadedTeams) {
        setTeams(loadedTeams);
      }
      setHydrated(true);
    }

    void hydrate();
    return () => {
      mounted = false;
    };
  }, []);

  // Persist to localStorage & server JSON backup
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(LS_CONFIG_KEY, JSON.stringify(config));
      localStorage.setItem(LS_TEAMS_KEY, JSON.stringify(teams));
    } catch {
      // ignore quota error
    }

    const timer = setTimeout(() => {
      void fetch("/api/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config, teams }),
      }).catch(() => {});
    }, 500);

    return () => clearTimeout(timer);
  }, [config, teams, hydrated]);

  const refreshRateLimit = useCallback(
    async (tokenOverride?: string) => {
      setRateLimitLoading(true);
      try {
        const res = await fetch("/api/rate-limit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            githubToken: tokenOverride ?? config.githubToken,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { rateLimit: RateLimitInfo | null };
          setRateLimit(data.rateLimit);
        }
      } catch {
        // ignore
      } finally {
        setRateLimitLoading(false);
      }
    },
    [config.githubToken]
  );

  useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(() => {
      void refreshRateLimit(config.githubToken);
    }, 350);
    return () => clearTimeout(t);
  }, [config.githubToken, hydrated, refreshRateLimit]);

  // Re-evaluate local thresholds when organizer tweaks kickoff, spike limits, or rolling window
  const handleConfigChange = (nextConfig: AuditConfig) => {
    setConfig(nextConfig);
    setTeams((prev) =>
      prev.map((team) => {
        if (team.status === "PENDING" || team.status === "AUDITING") {
          return team;
        }
        const eventStartMs = Date.parse(nextConfig.eventStartTime);
        const createdMs = team.repoMetadata?.createdAt
          ? Date.parse(team.repoMetadata.createdAt)
          : NaN;
        const deltaFromEventMs =
          Number.isFinite(createdMs) && Number.isFinite(eventStartMs)
            ? createdMs - eventStartMs
            : team.repoMetadata?.deltaFromEventMs ?? null;

        const { updatedCommits, spikeCount, massiveCommit1, spikeFlag } =
          evaluateCommitSpikes(team.commits, nextConfig);

        const { annotatedCommits, temporalFlags, temporalAnalysis } =
          evaluateTemporalAndAntiBypass(
            updatedCommits,
            nextConfig,
            team.repoMetadata?.createdAt
          );

        const baseFlags = team.flags.filter(
          (f) =>
            f !== "CREATED_BEFORE_EVENT" &&
            f !== "MASSIVE_COMMIT_1" &&
            f !== "STRIKE_1_WARNING" &&
            f !== "FLAGGED_2_STRIKES" &&
            !SCRIPTED_COMMIT_FLAGS.has(f)
        );
        const nextFlags: AuditFlag[] = [...baseFlags];
        if (deltaFromEventMs !== null && deltaFromEventMs < 0) {
          nextFlags.push("CREATED_BEFORE_EVENT");
        }
        if (massiveCommit1) nextFlags.push("MASSIVE_COMMIT_1");
        if (spikeFlag) nextFlags.push(spikeFlag);
        for (const tf of temporalFlags) {
          if (!nextFlags.includes(tf)) nextFlags.push(tf);
        }

        return {
          ...team,
          commits: annotatedCommits,
          spikeCount,
          temporalAnalysis,
          flags: nextFlags,
          repoMetadata: team.repoMetadata
            ? { ...team.repoMetadata, deltaFromEventMs }
            : null,
          status: classifyTeamStatus(nextFlags, team.deployment),
        };
      })
    );
  };

  const handleAddTeams = (inputs: TeamInput[]) => {
    setTeams((prev) => {
      const next = [...prev, ...inputs.map(createPendingTeam)];
      return applyCrossTeamDuplicateDetection(next);
    });
  };

  const handleLoadDemo = () => {
    const demo = createDemoDataset();
    setConfig((prev) => ({
      ...prev,
      eventStartTime: DEFAULT_CONFIG.eventStartTime,
      firstCommitMaxLines: DEFAULT_CONFIG.firstCommitMaxLines,
      subsequentMaxLines: DEFAULT_CONFIG.subsequentMaxLines,
      strikesToFlag: DEFAULT_CONFIG.strikesToFlag,
      rollingWindowMinutes: DEFAULT_CONFIG.rollingWindowMinutes,
      rollingWindowMaxLines: DEFAULT_CONFIG.rollingWindowMaxLines,
    }));
    setTeams(demo);
    setSelectedTeamId(null);
    setStatusBanner(
      "Loaded 15 sample teams across 4 PS_IDs—including ScriptSlicers (automated commit-splitting suspect). Click any row for forensic drill-down."
    );
  };

  const handleClearAll = () => {
    setTeams([]);
    setSelectedTeamId(null);
    setStatusBanner("Cleared all queued teams.");
  };

  const runBatchForSubset = useCallback(
    async (targetTeams: TeamAuditResult[]) => {
      if (targetTeams.length === 0 || isAuditing) return;

      const targetIds = new Set(targetTeams.map((t) => t.id));
      setIsAuditing(true);
      setAuditProgress({ completed: 0, total: targetTeams.length });
      setAuditingTeamIds(targetIds);
      setStatusBanner(null);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const res = await fetch("/api/audit/batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            teams: targetTeams.map((t) => ({
              id: t.id,
              team_name: t.team_name,
              ps_id: t.ps_id,
              repo_url: t.repo_url,
              deployed_url: t.deployed_url,
            })),
            config,
          }),
        });

        if (!res.ok || !res.body) {
          throw new Error(`Batch API failed with status ${res.status}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            if (!line.trim()) continue;
            const event = JSON.parse(line) as AuditStreamEvent;

            if (event.rateLimit) setRateLimit(event.rateLimit);

            if (event.type === "progress" && event.result) {
              const incoming = event.result;
              setAuditProgress({
                completed: event.completed ?? 0,
                total: event.total ?? targetTeams.length,
              });
              setAuditingTeamIds((prev) => {
                const copy = new Set(prev);
                copy.delete(incoming.id);
                return copy;
              });
              setTeams((prev) => {
                const replaced = prev.map((existing) =>
                  existing.id === incoming.id
                    ? {
                        ...incoming,
                        override: existing.override,
                        watched: existing.watched,
                      }
                    : existing
                );
                return applyCrossTeamDuplicateDetection(replaced);
              });
            } else if (event.type === "complete" && event.results) {
              const resultMap = new Map(event.results.map((r) => [r.id, r]));
              setTeams((prev) => {
                const merged = prev.map((existing) => {
                  const updated = resultMap.get(existing.id);
                  return updated
                    ? {
                        ...updated,
                        override: existing.override,
                        watched: existing.watched,
                      }
                    : existing;
                });
                return applyCrossTeamDuplicateDetection(merged);
              });
              setLastMonitoredAt(new Date().toISOString());
              setStatusBanner(
                `Batch audit completed across ${event.results.length} team(s).`
              );
            } else if (event.type === "error") {
              setStatusBanner(event.message ?? "Batch audit error occurred.");
            }
          }
        }
      } catch (err) {
        if ((err as Error)?.name === "AbortError") {
          setStatusBanner("Batch audit stopped by organizer.");
        } else {
          setStatusBanner(
            err instanceof Error ? err.message : "Batch audit failed."
          );
        }
      } finally {
        setIsAuditing(false);
        setAuditingTeamIds(new Set());
        abortControllerRef.current = null;
      }
    },
    [config, isAuditing]
  );

  const handleRerunSingle = async (team: TeamAuditResult) => {
    setAuditingTeamIds((prev) => new Set(prev).add(team.id));
    try {
      const res = await fetch("/api/audit/single", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          team: {
            id: team.id,
            team_name: team.team_name,
            ps_id: team.ps_id,
            repo_url: team.repo_url,
            deployed_url: team.deployed_url,
          },
          config,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          result: TeamAuditResult;
          rateLimit: RateLimitInfo | null;
        };
        if (data.rateLimit) setRateLimit(data.rateLimit);
        setLastMonitoredAt(new Date().toISOString());
        setTeams((prev) => {
          const updated = prev.map((t) =>
            t.id === team.id
              ? { ...data.result, override: t.override, watched: t.watched }
              : t
          );
          return applyCrossTeamDuplicateDetection(updated);
        });
      }
    } finally {
      setAuditingTeamIds((prev) => {
        const copy = new Set(prev);
        copy.delete(team.id);
        return copy;
      });
    }
  };

  const handleSaveOverride = (
    teamId: string,
    decision: OverrideDecision,
    notes: string
  ) => {
    setTeams((prev) =>
      prev.map((t) =>
        t.id === teamId
          ? {
              ...t,
              override: {
                decision,
                notes,
                updatedAt: new Date().toISOString(),
              },
            }
          : t
      )
    );
  };

  const handleQuickMark = (teamId: string, decision: OverrideDecision) => {
    setTeams((prev) =>
      prev.map((t) =>
        t.id === teamId
          ? {
              ...t,
              override: {
                decision,
                notes: t.override?.notes ?? "",
                updatedAt: new Date().toISOString(),
              },
            }
          : t
      )
    );
  };

  const handleToggleWatch = (teamId: string) => {
    setTeams((prev) =>
      prev.map((t) => (t.id === teamId ? { ...t, watched: !t.watched } : t))
    );
  };

  const handleWatchIds = (teamIds: string[], watched: boolean) => {
    const idSet = new Set(teamIds);
    setTeams((prev) =>
      prev.map((t) => (idSet.has(t.id) ? { ...t, watched } : t))
    );
  };

  const handleExportJson = () => {
    const sortedTeams = [...teams].sort((a, b) => {
      const rankDiff = getRiskPriorityRank(a) - getRiskPriorityRank(b);
      if (rankDiff !== 0) return rankDiff;
      return a.ps_id.localeCompare(b.ps_id);
    });

    const payload = {
      platform: "Analyser",
      exportedAt: new Date().toISOString(),
      config: {
        eventStartTime: config.eventStartTime,
        firstCommitMaxLines: config.firstCommitMaxLines,
        subsequentMaxLines: config.subsequentMaxLines,
        strikesToFlag: config.strikesToFlag,
        rollingWindowMinutes: config.rollingWindowMinutes,
        rollingWindowMaxLines: config.rollingWindowMaxLines,
      },
      summary: {
        total: teams.length,
        clean: teams.filter((t) => getEffectiveStatus(t) === "CLEAN").length,
        warning: teams.filter((t) => getEffectiveStatus(t) === "WARNING")
          .length,
        flagged: teams.filter((t) => getEffectiveStatus(t) === "FLAGGED")
          .length,
        scriptedCommitSuspects: teams.filter(
          (t) => t.temporalAnalysis?.scriptedCommitSuspect
        ).length,
      },
      teams: sortedTeams,
    };
    downloadBlob(
      JSON.stringify(payload, null, 2),
      "audit_results.json",
      "application/json"
    );
  };

  const handleImportJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as
        | TeamAuditResult[]
        | { teams?: TeamAuditResult[]; config?: Partial<AuditConfig> };

      const importedTeams = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.teams)
          ? parsed.teams
          : [];

      if (importedTeams.length === 0) {
        setStatusBanner("JSON file contained no team records.");
        return;
      }

      if (!Array.isArray(parsed) && parsed.config) {
        setConfig((prev) => ({ ...prev, ...parsed.config }));
      }
      setTeams(applyCrossTeamDuplicateDetection(importedTeams));
      setStatusBanner(`Imported ${importedTeams.length} team(s) from JSON.`);
    } catch {
      setStatusBanner("Invalid JSON file format.");
    }
  };

  const handleExportCsv = () => {
    const csv = buildAuditCsv(teams);
    downloadBlob(csv, "audit_results.csv", "text/csv;charset=utf-8");
  };

  const triggerPrint = (mode: PrintMode) => {
    setPrintMode(mode);
    setShowPrintMenu(false);
    setTimeout(() => {
      window.print();
    }, 80);
  };

  const selectedTeam = useMemo(
    () => teams.find((t) => t.id === selectedTeamId) ?? null,
    [teams, selectedTeamId]
  );

  const watchedTeams = useMemo(
    () => teams.filter((t) => Boolean(t.watched)),
    [teams]
  );

  const flaggedOrPendingTeams = useMemo(
    () =>
      teams.filter((t) => {
        const eff = getEffectiveStatus(t);
        return eff === "FLAGGED" || eff === "WARNING" || eff === "PENDING";
      }),
    [teams]
  );

  useEffect(() => {
    if (autoRefreshSeconds <= 0 || isAuditing) return;
    const target = autoMonitorScope === "WATCHED" ? watchedTeams : teams;
    if (target.length === 0) return;

    const id = setInterval(() => {
      void runBatchForSubset(target);
    }, autoRefreshSeconds * 1000);
    return () => clearInterval(id);
  }, [
    autoRefreshSeconds,
    autoMonitorScope,
    isAuditing,
    watchedTeams,
    teams,
    runBatchForSubset,
  ]);

  return (
    <>
      <div className="no-print min-h-screen bg-[#0f172a] text-slate-100">
        {/* Top Control Room Navbar */}
        <header className="sticky top-0 z-30 border-b border-[#334155] bg-[#0f172a]/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-500/40 bg-cyan-500/15 text-cyan-400 shadow-inner">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-base font-bold tracking-tight text-white sm:text-lg">
                    Analyser
                  </h1>
                  <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
                    AI-Era Integrity Control Room
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Commit #2 Proof · AI-Adjusted Spikes · Anti-Commit-Splitting Forensics · Live Health
                </p>
              </div>
            </div>

            {/* Dual Export & Print Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={jsonImportRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImportJson(file);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => jsonImportRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#334155] bg-[#1e293b] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500/50 hover:text-white"
              >
                <Upload className="h-3.5 w-3.5 text-slate-400" />
                Import JSON
              </button>

              <button
                type="button"
                onClick={handleExportJson}
                disabled={teams.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#334155] bg-[#1e293b] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-40"
              >
                <FileJson className="h-3.5 w-3.5 text-cyan-400" />
                Export JSON
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                disabled={teams.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#334155] bg-[#1e293b] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-40"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
                Export CSV
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowPrintMenu((v) => !v)}
                  disabled={teams.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-40"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print / PDF Judge Sheet
                </button>
                {showPrintMenu && (
                  <div className="absolute right-0 mt-1.5 w-60 rounded-lg border border-[#334155] bg-[#1e293b] p-1.5 shadow-2xl">
                    <button
                      type="button"
                      onClick={() => triggerPrint("FLAGGED_ONLY")}
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                    >
                      <Download className="h-3.5 w-3.5 text-rose-400" />
                      Print Flagged Teams Only
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerPrint("GROUPED_BY_PS")}
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                    >
                      <Download className="h-3.5 w-3.5 text-cyan-400" />
                      Print All Grouped by PS_ID
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="mx-auto max-w-[1600px] space-y-5 px-4 py-5 sm:px-6">
          {statusBanner && (
            <div className="flex items-center justify-between rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-4 py-2 text-xs text-cyan-200">
              <span>{statusBanner}</span>
              <button
                type="button"
                onClick={() => setStatusBanner(null)}
                className="ml-4 font-semibold text-cyan-300 hover:text-white"
              >
                Dismiss
              </button>
            </div>
          )}

          <ConfigDrawer
            config={config}
            teamCount={teams.length}
            onChange={handleConfigChange}
            rateLimit={rateLimit}
            rateLimitLoading={rateLimitLoading}
            onRefreshRateLimit={() => void refreshRateLimit()}
          />

          <BulkIngestionPanel
            teamCount={teams.length}
            watchedCount={watchedTeams.length}
            flaggedOrPendingCount={flaggedOrPendingTeams.length}
            isAuditing={isAuditing}
            auditProgress={auditProgress}
            autoRefreshSeconds={autoRefreshSeconds}
            autoMonitorScope={autoMonitorScope}
            lastMonitoredAt={lastMonitoredAt}
            onAddTeams={handleAddTeams}
            onLoadDemo={handleLoadDemo}
            onRunAll={() => void runBatchForSubset(teams)}
            onRunWatched={() => void runBatchForSubset(watchedTeams)}
            onRunFlaggedOrPending={() =>
              void runBatchForSubset(flaggedOrPendingTeams)
            }
            onChangeAutoRefreshSeconds={setAutoRefreshSeconds}
            onChangeAutoMonitorScope={setAutoMonitorScope}
            onCancelAudit={() => abortControllerRef.current?.abort()}
            onClearAll={handleClearAll}
          />

          <KpiCards teams={teams} />

          <AnalyticsCharts
            teams={teams}
            onSelectTeam={(t) => setSelectedTeamId(t.id)}
          />

          <AuditTable
            teams={teams}
            selectedTeamId={selectedTeamId}
            auditingTeamIds={auditingTeamIds}
            onSelectTeam={(t) => setSelectedTeamId(t.id)}
            onRerunTeam={(t) => void handleRerunSingle(t)}
            onToggleWatch={handleToggleWatch}
            onWatchIds={handleWatchIds}
            onQuickMark={handleQuickMark}
          />
        </main>

        <ForensicDrawer
          team={selectedTeam}
          config={config}
          onClose={() => setSelectedTeamId(null)}
          onSaveOverride={handleSaveOverride}
        />
      </div>

      <PrintJudgeSheet
        teams={teams}
        mode={printMode}
        eventStartTime={config.eventStartTime}
      />
    </>
  );
}
