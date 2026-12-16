import { NextRequest, NextResponse } from "next/server";
import { auditSingleTeam } from "@/lib/github-auditor";
import { AuditConfig, TeamInput } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      team: TeamInput;
      config: AuditConfig;
    };
    if (!body?.team?.team_name || !body?.team?.repo_url) {
      return NextResponse.json(
        { error: "Missing team_name or repo_url" },
        { status: 400 }
      );
    }

    const { result, rateLimit } = await auditSingleTeam(body.team, body.config);
    return NextResponse.json({ result, rateLimit });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Audit failed" },
      { status: 500 }
    );
  }
}
