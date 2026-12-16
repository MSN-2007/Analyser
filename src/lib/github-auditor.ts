import {
  classifyTeamStatus,
  countSourceAdditions,
  createEmptyTemporalAnalysis,
  evaluateCommitSpikes,
  evaluateTemporalAndAntiBypass,
  isDocumentationFile,
  matchCommit2IdentityContent,
  parseGitHubRepoUrl,
} from "./rules";
import {
  AuditConfig,
  AuditFlag,
  CommitMetric,
  DeploymentCheck,
  RateLimitInfo,
  RepoMetadata,
  SecondCommitProof,
  TeamAuditResult,
  TeamInput,
} from "./types";

const GITHUB_API_BASE = "https://api.github.com";

export function resolveGitHubToken(configToken?: string): string {
  const trimmed = (configToken ?? "").trim();
  if (trimmed) return trimmed;
  return (process.env.GITHUB_TOKEN ?? "").trim();
}

function buildGitHubHeaders(token: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "RepoGuard-AI-Hackathon-Auditor",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export function extractRateLimitFromHeaders(
  headers: Headers,
  authenticated: boolean
): RateLimitInfo | null {
  const limit = Number(headers.get("x-ratelimit-limit"));
  const remaining = Number(headers.get("x-ratelimit-remaining"));
  const reset = Number(headers.get("x-ratelimit-reset"));
  if (Number.isNaN(limit) || Number.isNaN(remaining)) return null;
  return {
    limit,
    remaining,
    resetAt: Number.isFinite(reset)
      ? new Date(reset * 1000).toISOString()
      : new Date().toISOString(),
    authenticated,
  };
}

export async function fetchGitHubRateLimit(
  rawToken?: string
): Promise<{ rateLimit: RateLimitInfo | null; error?: string }> {
  const token = resolveGitHubToken(rawToken);
  try {
    const res = await fetch(`${GITHUB_API_BASE}/rate_limit`, {
      headers: buildGitHubHeaders(token),
      cache: "no-store",
    });
    if (!res.ok) {
      return {
        rateLimit: extractRateLimitFromHeaders(res.headers, Boolean(token)),
        error: `GitHub API returned ${res.status}`,
      };
    }
    const json = (await res.json()) as {
      resources?: { core?: { limit: number; remaining: number; reset: number } };
    };
    const core = json.resources?.core;
    if (core) {
      return {
        rateLimit: {
          limit: core.limit,
          remaining: core.remaining,
          resetAt: new Date(core.reset * 1000).toISOString(),
          authenticated: Boolean(token),
        },
      };
    }
    return {
      rateLimit: extractRateLimitFromHeaders(res.headers, Boolean(token)),
    };
  } catch (err) {
    return {
      rateLimit: null,
      error: err instanceof Error ? err.message : "Failed to reach GitHub API",
    };
  }
}

export async function checkDeploymentHealth(
  rawUrl: string
): Promise<DeploymentCheck> {
  const trimmed = (rawUrl ?? "").trim();
  const checkedAt = new Date().toISOString();

  if (!trimmed) {
    return {
      url: "",
      checkedAt,
      statusCode: null,
      statusLabel: "No URL",
      isLive: false,
      responseTimeMs: null,
      error: "No deployed URL submitted",
    };
  }

  const normalizedUrl = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  const start = Date.now();

  try {
    const res = await fetch(normalizedUrl, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "RepoGuard-AI-HealthCheck/1.0",
      },
      cache: "no-store",
    });
    const elapsed = Date.now() - start;
    const isLive = res.status >= 200 && res.status < 400;
    const statusLabel = `${res.status} ${res.statusText || (isLive ? "OK" : "Error")}`.trim();
    return {
      url: normalizedUrl,
      checkedAt,
      statusCode: res.status,
      statusLabel,
      isLive,
      responseTimeMs: elapsed,
    };
  } catch (err) {
    const elapsed = Date.now() - start;
    const isAbort =
      err instanceof Error &&
      (err.name === "AbortError" || err.message.toLowerCase().includes("abort"));
    return {
      url: normalizedUrl,
      checkedAt,
      statusCode: null,
      statusLabel: isAbort ? "Timeout/Down" : "Down",
      isLive: false,
      responseTimeMs: elapsed,
      error: isAbort
        ? "Request timed out after 8s"
        : err instanceof Error
          ? err.message
          : "Connection failed",
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));

  async function runWorker() {
    while (true) {
      const currentIndex = nextIndex++;
      if (currentIndex >= items.length) break;
      results[currentIndex] = await worker(items[currentIndex], currentIndex);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

interface GitHubRepoResponse {
  full_name: string;
  html_url: string;
  created_at: string;
  fork: boolean;
  default_branch: string;
}

interface GitHubCommitSummary {
  sha: string;
  commit: {
    message: string;
    author?: { name?: string; date?: string };
  };
  author?: { login?: string } | null;
}

interface GitHubCommitFile {
  filename: string;
  status?: string;
  additions?: number;
  deletions?: number;
}

interface GitHubCommitDetail {
  sha: string;
  commit: {
    message: string;
    author?: { name?: string; date?: string };
  };
  author?: { login?: string } | null;
  files?: GitHubCommitFile[];
}

function parseNextLink(linkHeader: string | null): string | null {
  if (!linkHeader) return null;
  const parts = linkHeader.split(",");
  for (const part of parts) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/);
    if (match) return match[1];
  }
  return null;
}

async function fetchAllCommitsChronological(
  owner: string,
  repo: string,
  headers: Record<string, string>,
  onRateLimit: (rl: RateLimitInfo | null) => void
): Promise<GitHubCommitSummary[]> {
  const commitsNewestFirst: GitHubCommitSummary[] = [];
  let nextUrl: string | null =
    `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?per_page=100`;
  let pages = 0;

  while (nextUrl && pages < 5) {
    const res = await fetch(nextUrl, { headers, cache: "no-store" });
    onRateLimit(
      extractRateLimitFromHeaders(res.headers, Boolean(headers.Authorization))
    );
    if (!res.ok) {
      if (res.status === 409) {
        // Empty repository
        return [];
      }
      throw new Error(`Commits fetch failed (${res.status})`);
    }
    const batch = (await res.json()) as GitHubCommitSummary[];
    commitsNewestFirst.push(...batch);
    nextUrl = parseNextLink(res.headers.get("link"));
    pages += 1;
  }

  // Reverse so index 0 is Commit #1 (oldest) -> Commit #N (newest)
  return commitsNewestFirst.reverse();
}

async function fetchFileContentAtRef(
  owner: string,
  repo: string,
  filePath: string,
  refSha: string,
  headers: Record<string, string>,
  onRateLimit: (rl: RateLimitInfo | null) => void
): Promise<string | null> {
  const encodedPath = filePath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(refSha)}`;

  const res = await fetch(url, { headers, cache: "no-store" });
  onRateLimit(
    extractRateLimitFromHeaders(res.headers, Boolean(headers.Authorization))
  );
  if (!res.ok) return null;

  const data = (await res.json()) as {
    content?: string;
    encoding?: string;
    download_url?: string;
  };

  if (data.content && data.encoding === "base64") {
    return Buffer.from(data.content.replace(/\n/g, ""), "base64").toString(
      "utf-8"
    );
  }

  if (data.download_url) {
    const rawRes = await fetch(data.download_url, { cache: "no-store" });
    if (rawRes.ok) return await rawRes.text();
  }

  return null;
}

export async function auditSingleTeam(
  team: TeamInput,
  config: AuditConfig
): Promise<{ result: TeamAuditResult; rateLimit: RateLimitInfo | null }> {
  const token = resolveGitHubToken(config.githubToken);
  const headers = buildGitHubHeaders(token);
  const rateLimitState: { current: RateLimitInfo | null } = { current: null };
  const updateRateLimit = (rl: RateLimitInfo | null) => {
    if (rl) rateLimitState.current = rl;
  };

  const parsed = parseGitHubRepoUrl(team.repo_url);
  const deploymentPromise = checkDeploymentHealth(team.deployed_url);

  if (!parsed) {
    const deployment = await deploymentPromise;
    const flags: AuditFlag[] = ["REPO_INACCESSIBLE"];
    if (!deployment.isLive) flags.push("DEPLOYMENT_UNREACHABLE");
    return {
      rateLimit: rateLimitState.current,
      result: {
        ...team,
        status: "FLAGGED",
        flags,
        repoMetadata: null,
        commits: [],
        totalCommits: 0,
        spikeCount: 0,
        temporalAnalysis: createEmptyTemporalAnalysis(
          config.rollingWindowMinutes
        ),
        secondCommitProof: {
          checked: false,
          passed: false,
          matchedFile: null,
          candidateFiles: [],
          snippet: null,
          matchedTeamName: false,
          matchedPsId: false,
          reason: "Invalid GitHub repository URL",
        },
        deployment,
        duplicateWith: [],
        errorMessage: "Invalid GitHub repository URL format",
        auditedAt: new Date().toISOString(),
        override: { decision: "NONE", notes: "", updatedAt: null },
      },
    };
  }

  try {
    const repoRes = await fetch(
      `${GITHUB_API_BASE}/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`,
      { headers, cache: "no-store" }
    );
    updateRateLimit(
      extractRateLimitFromHeaders(repoRes.headers, Boolean(token))
    );

    if (!repoRes.ok) {
      const deployment = await deploymentPromise;
      const flags: AuditFlag[] = ["REPO_INACCESSIBLE"];
      if (!deployment.isLive) flags.push("DEPLOYMENT_UNREACHABLE");
      const reason =
        repoRes.status === 404
          ? "Repository not found or private (404)"
          : repoRes.status === 403 && rateLimitState.current?.remaining === 0
            ? "GitHub API rate limit exceeded — add a PAT in Config"
            : `GitHub API returned HTTP ${repoRes.status}`;

      return {
        rateLimit: rateLimitState.current,
        result: {
          ...team,
          status: "FLAGGED",
          flags,
          repoMetadata: {
            owner: parsed.owner,
            repo: parsed.repo,
            fullName: parsed.fullName,
            htmlUrl: `https://github.com/${parsed.owner}/${parsed.repo}`,
            createdAt: null,
            deltaFromEventMs: null,
            isFork: false,
            defaultBranch: null,
            contributors: [],
            initialCommitSha: null,
          },
          commits: [],
          totalCommits: 0,
          spikeCount: 0,
          temporalAnalysis: createEmptyTemporalAnalysis(
            config.rollingWindowMinutes
          ),
          secondCommitProof: {
            checked: false,
            passed: false,
            matchedFile: null,
            candidateFiles: [],
            snippet: null,
            matchedTeamName: false,
            matchedPsId: false,
            reason,
          },
          deployment,
          duplicateWith: [],
          errorMessage: reason,
          auditedAt: new Date().toISOString(),
          override: { decision: "NONE", notes: "", updatedAt: null },
        },
      };
    }

    const repoData = (await repoRes.json()) as GitHubRepoResponse;

    // Fetch contributors, GitHub PushEvents, & chronological commits concurrently
    const [contributorsRes, eventsRes, chronologicalCommits, deployment] =
      await Promise.all([
        fetch(
          `${GITHUB_API_BASE}/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/contributors?per_page=10`,
          { headers, cache: "no-store" }
        ).catch(() => null),
        fetch(
          `${GITHUB_API_BASE}/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/events?per_page=100`,
          { headers, cache: "no-store" }
        ).catch(() => null),
        fetchAllCommitsChronological(
          parsed.owner,
          parsed.repo,
          headers,
          updateRateLimit
        ),
        deploymentPromise,
      ]);

    // Map commit SHA -> server-side GitHub PushEvent timestamp & batch size
    const pushInfoBySha = new Map<
      string,
      { pushTimestamp: string; pushBatchSize: number }
    >();
    if (eventsRes && eventsRes.ok) {
      updateRateLimit(
        extractRateLimitFromHeaders(eventsRes.headers, Boolean(token))
      );
      const eventsJson = (await eventsRes.json()) as Array<{
        type?: string;
        created_at?: string;
        payload?: {
          size?: number;
          commits?: Array<{ sha?: string }>;
        };
      }>;
      if (Array.isArray(eventsJson)) {
        for (const ev of eventsJson) {
          if (ev.type === "PushEvent" && ev.created_at) {
            const batchCommits = ev.payload?.commits ?? [];
            const batchSize = ev.payload?.size ?? batchCommits.length;
            for (const c of batchCommits) {
              if (c.sha && !pushInfoBySha.has(c.sha)) {
                pushInfoBySha.set(c.sha, {
                  pushTimestamp: ev.created_at,
                  pushBatchSize: batchSize,
                });
              }
            }
          }
        }
      }
    }

    let contributors: string[] = [];
    if (contributorsRes && contributorsRes.ok) {
      updateRateLimit(
        extractRateLimitFromHeaders(contributorsRes.headers, Boolean(token))
      );
      const contribJson = (await contributorsRes.json()) as Array<{
        login?: string;
      }>;
      if (Array.isArray(contribJson)) {
        contributors = contribJson
          .map((c) => c.login ?? "")
          .filter(Boolean);
      }
    }

    const flags: AuditFlag[] = [];
    const eventStartMs = Date.parse(config.eventStartTime);
    const createdMs = Date.parse(repoData.created_at);
    const deltaFromEventMs =
      Number.isFinite(createdMs) && Number.isFinite(eventStartMs)
        ? createdMs - eventStartMs
        : null;

    if (deltaFromEventMs !== null && deltaFromEventMs < 0) {
      flags.push("CREATED_BEFORE_EVENT");
    }
    if (repoData.fork) {
      flags.push("IS_FORK");
    }

    const initialCommitSha = chronologicalCommits[0]?.sha ?? null;

    // Fetch detailed stats for up to 120 commits (always including Commit #1 and #2)
    const commitsToInspect = chronologicalCommits.slice(0, 120);
    const commitDetails = await runWithConcurrency(
      commitsToInspect,
      5,
      async (summary): Promise<GitHubCommitDetail | null> => {
        const res = await fetch(
          `${GITHUB_API_BASE}/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/commits/${encodeURIComponent(summary.sha)}`,
          { headers, cache: "no-store" }
        );
        updateRateLimit(
          extractRateLimitFromHeaders(res.headers, Boolean(token))
        );
        if (!res.ok) return null;
        return (await res.json()) as GitHubCommitDetail;
      }
    );

    const rawCommitMetrics: CommitMetric[] = commitsToInspect.map(
      (summary, idx) => {
        const detail = commitDetails[idx];
        const files = detail?.files ?? [];
        const { sourceAdditions, totalAdditions } =
          countSourceAdditions(files);
        const totalDeletions = files.reduce(
          (sum, f) => sum + (f.deletions ?? 0),
          0
        );
        const pushInfo = pushInfoBySha.get(summary.sha);
        return {
          index: idx + 1,
          sha: summary.sha,
          shortSha: summary.sha.slice(0, 7),
          message: (summary.commit?.message ?? "").split("\n")[0].slice(0, 120),
          author:
            summary.author?.login ||
            summary.commit?.author?.name ||
            "Unknown",
          date: summary.commit?.author?.date ?? "",
          pushTimestamp: pushInfo?.pushTimestamp ?? null,
          pushBatchSize: pushInfo?.pushBatchSize ?? null,
          sourceAdditions,
          totalAdditions,
          totalDeletions,
          filesChanged: files.length,
          isSpike: false,
          isMassiveFirst: false,
          touchedFiles: files.slice(0, 8).map((f) => f.filename),
        };
      }
    );

    const { updatedCommits, spikeCount, massiveCommit1, spikeFlag } =
      evaluateCommitSpikes(rawCommitMetrics, config);

    if (massiveCommit1) flags.push("MASSIVE_COMMIT_1");
    if (spikeFlag) flags.push(spikeFlag);

    const { annotatedCommits, temporalFlags, temporalAnalysis } =
      evaluateTemporalAndAntiBypass(updatedCommits, config, repoData.created_at);
    for (const tf of temporalFlags) {
      if (!flags.includes(tf)) flags.push(tf);
    }

    // Rule 2: Mandatory 2nd Commit Verification
    let secondCommitProof: SecondCommitProof;
    if (chronologicalCommits.length < 2) {
      flags.push("LESS_THAN_2_COMMITS");
      secondCommitProof = {
        checked: true,
        passed: false,
        matchedFile: null,
        candidateFiles: [],
        snippet: null,
        matchedTeamName: false,
        matchedPsId: false,
        reason: `Only ${chronologicalCommits.length} commit(s) found; at least 2 required`,
      };
    } else {
      const commit2Summary = chronologicalCommits[1];
      const commit2Detail = commitDetails[1];
      const commit2Files = commit2Detail?.files ?? [];
      const docFiles = commit2Files.filter(
        (f) =>
          isDocumentationFile(f.filename) &&
          (f.status === "added" ||
            f.status === "modified" ||
            f.status === "renamed" ||
            !f.status)
      );

      if (docFiles.length === 0) {
        flags.push("INVALID_2ND_COMMIT");
        secondCommitProof = {
          checked: true,
          passed: false,
          matchedFile: null,
          candidateFiles: [],
          snippet: null,
          matchedTeamName: false,
          matchedPsId: false,
          reason:
            "Commit #2 did not add or modify a README, LICENSE, .md, or .txt file",
        };
      } else {
        let bestMatch: SecondCommitProof | null = null;
        for (const docFile of docFiles) {
          const content = await fetchFileContentAtRef(
            parsed.owner,
            parsed.repo,
            docFile.filename,
            commit2Summary.sha,
            headers,
            updateRateLimit
          );
          if (content === null) continue;

          const match = matchCommit2IdentityContent(
            content,
            team.team_name,
            team.ps_id
          );

          const candidateProof: SecondCommitProof = {
            checked: true,
            passed: match.passed,
            matchedFile: docFile.filename,
            candidateFiles: docFiles.map((f) => f.filename),
            snippet: match.snippet || null,
            matchedTeamName: match.matchedTeamName,
            matchedPsId: match.matchedPsId,
            reason: match.passed
              ? `Verified Team Name & PS_ID in ${docFile.filename} at Commit #2`
              : `Checked ${docFile.filename}: missing ${!match.matchedTeamName ? "Team Name" : ""}${!match.matchedTeamName && !match.matchedPsId ? " and " : ""}${!match.matchedPsId ? "PS_ID" : ""}`,
          };

          if (match.passed) {
            bestMatch = candidateProof;
            break;
          }
          if (!bestMatch) bestMatch = candidateProof;
        }

        if (!bestMatch) {
          flags.push("INVALID_2ND_COMMIT");
          secondCommitProof = {
            checked: true,
            passed: false,
            matchedFile: null,
            candidateFiles: docFiles.map((f) => f.filename),
            snippet: null,
            matchedTeamName: false,
            matchedPsId: false,
            reason: "Unable to read documentation file content at Commit #2",
          };
        } else {
          if (!bestMatch.passed) {
            flags.push("INVALID_2ND_COMMIT");
          }
          secondCommitProof = bestMatch;
        }
      }
    }

    if (!deployment.isLive) {
      flags.push("DEPLOYMENT_UNREACHABLE");
    }

    const repoMetadata: RepoMetadata = {
      owner: parsed.owner,
      repo: parsed.repo,
      fullName: repoData.full_name.toLowerCase(),
      htmlUrl: repoData.html_url,
      createdAt: repoData.created_at,
      deltaFromEventMs,
      isFork: repoData.fork,
      defaultBranch: repoData.default_branch,
      contributors,
      initialCommitSha,
    };

    const status = classifyTeamStatus(flags, deployment);

    return {
      rateLimit: rateLimitState.current,
      result: {
        ...team,
        status,
        flags,
        repoMetadata,
        commits: annotatedCommits,
        totalCommits: chronologicalCommits.length,
        spikeCount,
        temporalAnalysis,
        secondCommitProof,
        deployment,
        duplicateWith: [],
        auditedAt: new Date().toISOString(),
        override: { decision: "NONE", notes: "", updatedAt: null },
      },
    };
  } catch (err) {
    const deployment = await deploymentPromise;
    const flags: AuditFlag[] = ["REPO_INACCESSIBLE"];
    if (!deployment.isLive) flags.push("DEPLOYMENT_UNREACHABLE");
    return {
      rateLimit: rateLimitState.current,
      result: {
        ...team,
        status: "FLAGGED",
        flags,
        repoMetadata: {
          owner: parsed.owner,
          repo: parsed.repo,
          fullName: parsed.fullName,
          htmlUrl: `https://github.com/${parsed.owner}/${parsed.repo}`,
          createdAt: null,
          deltaFromEventMs: null,
          isFork: false,
          defaultBranch: null,
          contributors: [],
          initialCommitSha: null,
        },
        commits: [],
        totalCommits: 0,
        spikeCount: 0,
        temporalAnalysis: createEmptyTemporalAnalysis(
          config.rollingWindowMinutes
        ),
        secondCommitProof: {
          checked: false,
          passed: false,
          matchedFile: null,
          candidateFiles: [],
          snippet: null,
          matchedTeamName: false,
          matchedPsId: false,
          reason:
            err instanceof Error ? err.message : "Unexpected audit error",
        },
        deployment,
        duplicateWith: [],
        errorMessage:
          err instanceof Error ? err.message : "Unexpected audit error",
        auditedAt: new Date().toISOString(),
        override: { decision: "NONE", notes: "", updatedAt: null },
      },
    };
  }
}
