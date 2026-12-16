import { NextRequest, NextResponse } from "next/server";
import { checkDeploymentHealth } from "@/lib/github-auditor";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { url?: string };
    const result = await checkDeploymentHealth(body.url ?? "");
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        url: "",
        checkedAt: new Date().toISOString(),
        statusCode: null,
        statusLabel: "Error",
        isLive: false,
        responseTimeMs: null,
        error: err instanceof Error ? err.message : "Health check failed",
      },
      { status: 500 }
    );
  }
}
