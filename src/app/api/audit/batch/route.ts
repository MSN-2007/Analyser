import { NextRequest } from "next/server";
import { auditSingleTeam, runWithConcurrency } from "@/lib/github-auditor";
import { applyCrossTeamDuplicateDetection } from "@/lib/rules";
import {
  AuditConfig,
  AuditStreamEvent,
  RateLimitInfo,
  TeamAuditResult,
  TeamInput,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = (await req.json()) as {
    teams: TeamInput[];
    config: AuditConfig;
  };

  const teams = Array.isArray(body?.teams) ? body.teams : [];
  const config = body?.config;

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: AuditStreamEvent) => {
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };

      try {
        send({
          type: "start",
          completed: 0,
          total: teams.length,
        });

        let completed = 0;
        let latestRateLimit: RateLimitInfo | null = null;
        const rawResults: TeamAuditResult[] = new Array(teams.length);

        await runWithConcurrency(teams, 5, async (team, idx) => {
          if (req.signal.aborted) return;
          const { result, rateLimit } = await auditSingleTeam(team, config);
          rawResults[idx] = result;
          if (rateLimit) latestRateLimit = rateLimit;
          completed += 1;

          send({
            type: "progress",
            completed,
            total: teams.length,
            result,
            rateLimit: latestRateLimit,
          });
        });

        const validResults = rawResults.filter(Boolean);
        const deduplicated = applyCrossTeamDuplicateDetection(validResults);

        send({
          type: "complete",
          completed: deduplicated.length,
          total: teams.length,
          results: deduplicated,
          rateLimit: latestRateLimit,
        });
      } catch (err) {
        send({
          type: "error",
          message: err instanceof Error ? err.message : "Batch audit failed",
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
