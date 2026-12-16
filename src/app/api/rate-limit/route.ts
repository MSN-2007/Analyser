import { NextRequest, NextResponse } from "next/server";
import { fetchGitHubRateLimit } from "@/lib/github-auditor";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      githubToken?: string;
    };
    const data = await fetchGitHubRateLimit(body.githubToken);
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json(
      {
        rateLimit: null,
        error: err instanceof Error ? err.message : "Failed to check rate limit",
      },
      { status: 500 }
    );
  }
}
