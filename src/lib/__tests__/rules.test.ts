import assert from "node:assert/strict";
import test from "node:test";
import { buildAuditCsv, parseTeamsCsvOrTsv } from "../csv";
import { createDemoDataset } from "../demo-data";
import {
  applyCrossTeamDuplicateDetection,
  classifyTeamStatus,
  countSourceAdditions,
  evaluateCommitSpikes,
  evaluateTemporalAndAntiBypass,
  isCountedSourceFile,
  isDocumentationFile,
  matchCommit2IdentityContent,
  parseGitHubRepoUrl,
} from "../rules";
import { CommitMetric } from "../types";

test("parseGitHubRepoUrl parses standard, .git, and subpath URLs", () => {
  assert.deepEqual(parseGitHubRepoUrl("https://github.com/MSN-2007/Analyser-.git"), {
    owner: "MSN-2007",
    repo: "Analyser-",
    fullName: "msn-2007/analyser-",
  });
  assert.deepEqual(parseGitHubRepoUrl("https://github.com/Org/Repo/tree/main"), {
    owner: "Org",
    repo: "Repo",
    fullName: "org/repo",
  });
  assert.equal(parseGitHubRepoUrl("https://gitlab.com/org/repo"), null);
});

test("isCountedSourceFile includes source extensions and ignores lockfiles/boilerplate", () => {
  assert.equal(isCountedSourceFile("src/app/page.tsx"), true);
  assert.equal(isCountedSourceFile("backend/main.py"), true);
  assert.equal(isCountedSourceFile("cmd/server/main.go"), true);
  assert.equal(isCountedSourceFile("package-lock.json"), false);
  assert.equal(isCountedSourceFile("yarn.lock"), false);
  assert.equal(isCountedSourceFile("pnpm-lock.yaml"), false);
  assert.equal(isCountedSourceFile("node_modules/react/index.js"), false);
  assert.equal(isCountedSourceFile("public/logo.svg"), false);
  assert.equal(isCountedSourceFile("tsconfig.json"), false);
});

test("countSourceAdditions filters out ignored files accurately", () => {
  const counts = countSourceAdditions([
    { filename: "src/index.ts", additions: 300 },
    { filename: "package-lock.json", additions: 5000 },
    { filename: "node_modules/pkg/a.js", additions: 800 },
    { filename: "styles/main.css", additions: 120 },
  ]);
  assert.equal(counts.sourceAdditions, 420);
  assert.equal(counts.totalAdditions, 6220);
});

test("isDocumentationFile and matchCommit2IdentityContent verify Team Name & PS_ID", () => {
  assert.equal(isDocumentationFile("README.md"), true);
  assert.equal(isDocumentationFile("docs/LICENSE"), true);
  assert.equal(isDocumentationFile("notes.txt"), true);
  assert.equal(isDocumentationFile("src/app.tsx"), false);

  const ok = matchCommit2IdentityContent(
    "# Team: Neural Pulse!!\nProblem Statement: ps_ai_01\nBuilt here.",
    "NeuralPulse",
    "PS-AI-01"
  );
  assert.equal(ok.passed, true);
  assert.equal(ok.matchedTeamName, true);
  assert.equal(ok.matchedPsId, true);

  const missingPs = matchCommit2IdentityContent(
    "# NeuralPulse\nAwesome AI project",
    "NeuralPulse",
    "PS-AI-01"
  );
  assert.equal(missingPs.passed, false);
  assert.equal(missingPs.matchedTeamName, true);
  assert.equal(missingPs.matchedPsId, false);
});

test("evaluateCommitSpikes applies Commit #1 allowance and two-strike rule", () => {
  const base: CommitMetric[] = [
    {
      index: 1,
      sha: "1",
      shortSha: "1",
      message: "init",
      author: "a",
      date: "2026-12-16T04:10:00Z",
      sourceAdditions: 2400,
      totalAdditions: 3000,
      totalDeletions: 0,
      filesChanged: 10,
      isSpike: false,
      isMassiveFirst: false,
      touchedFiles: [],
    },
    {
      index: 2,
      sha: "2",
      shortSha: "2",
      message: "docs",
      author: "a",
      date: "2026-12-16T04:20:00Z",
      sourceAdditions: 15,
      totalAdditions: 15,
      totalDeletions: 0,
      filesChanged: 1,
      isSpike: false,
      isMassiveFirst: false,
      touchedFiles: [],
    },
    {
      index: 3,
      sha: "3",
      shortSha: "3",
      message: "dump 1",
      author: "a",
      date: "2026-12-16T05:00:00Z",
      sourceAdditions: 1350,
      totalAdditions: 1350,
      totalDeletions: 0,
      filesChanged: 5,
      isSpike: false,
      isMassiveFirst: false,
      touchedFiles: [],
    },
    {
      index: 4,
      sha: "4",
      shortSha: "4",
      message: "dump 2",
      author: "a",
      date: "2026-12-16T06:00:00Z",
      sourceAdditions: 1500,
      totalAdditions: 1500,
      totalDeletions: 0,
      filesChanged: 5,
      isSpike: false,
      isMassiveFirst: false,
      touchedFiles: [],
    },
  ];

  const twoSpikes = evaluateCommitSpikes(base, {
    firstCommitMaxLines: 2500,
    subsequentMaxLines: 1200,
    strikesToFlag: 2,
  });
  assert.equal(twoSpikes.massiveCommit1, false);
  assert.equal(twoSpikes.spikeCount, 2);
  assert.equal(twoSpikes.spikeFlag, "FLAGGED_2_STRIKES");

  const oneSpike = evaluateCommitSpikes(base.slice(0, 3), {
    firstCommitMaxLines: 2500,
    subsequentMaxLines: 1200,
    strikesToFlag: 2,
  });
  assert.equal(oneSpike.spikeCount, 1);
  assert.equal(oneSpike.spikeFlag, "STRIKE_1_WARNING");
});

test("evaluateTemporalAndAntiBypass catches commit-splitting script while sparing human cadence", () => {
  // Scripted 6-commit burst: ~700 lines every 15s, alphabetical files, backdated 5h before push
  const startMs = Date.parse("2026-12-16T04:30:00Z");
  const pushIso = "2026-12-16T10:00:00Z";
  const files = [
    "src/app.tsx",
    "README.md",
    "src/a_auth.ts",
    "src/b_db.ts",
    "src/c_engine.ts",
    "src/d_routes.ts",
    "src/e_ui.tsx",
  ];
  const scriptedCommits: CommitMetric[] = files.map((file, idx) => ({
    index: idx + 1,
    sha: `s${idx}`,
    shortSha: `s${idx}`,
    message: `commit ${idx + 1}`,
    author: "cheater",
    date: new Date(
      startMs + (idx <= 1 ? idx * 120000 : 240000 + idx * 15000)
    ).toISOString(),
    pushTimestamp: idx >= 2 ? pushIso : null,
    pushBatchSize: idx >= 2 ? 6 : 1,
    sourceAdditions: idx === 0 ? 1100 : idx === 1 ? 20 : 695 + (idx % 3) * 10,
    totalAdditions: 720,
    totalDeletions: 0,
    filesChanged: 2,
    isSpike: false,
    isMassiveFirst: false,
    touchedFiles: [file],
  }));

  const detected = evaluateTemporalAndAntiBypass(
    scriptedCommits,
    {
      subsequentMaxLines: 1200,
      rollingWindowMinutes: 20,
      rollingWindowMaxLines: 2500,
    },
    "2026-12-16T04:20:00Z"
  );

  assert.equal(detected.temporalAnalysis.scriptedCommitSuspect, true);
  assert.ok(detected.temporalFlags.includes("INHUMAN_COMMIT_CADENCE"));
  assert.ok(detected.temporalFlags.includes("SERVER_PUSH_CLUSTERING"));
  assert.ok(detected.temporalFlags.includes("MECHANICAL_CHUNKING"));
  assert.ok(detected.temporalFlags.includes("CUMULATIVE_VELOCITY_SPIKE"));
  assert.equal(detected.temporalAnalysis.temporalAnomalyScore, 100);

  // Human cadence: 45m apart, varied sizes, pushed immediately
  const humanCommits: CommitMetric[] = [900, 20, 410, 680, 290, 540].map(
    (lines, idx) => {
      const iso = new Date(startMs + idx * 45 * 60 * 1000).toISOString();
      return {
        index: idx + 1,
        sha: `h${idx}`,
        shortSha: `h${idx}`,
        message: `work ${idx + 1}`,
        author: "student",
        date: iso,
        pushTimestamp: new Date(Date.parse(iso) + 20000).toISOString(),
        pushBatchSize: 1,
        sourceAdditions: lines,
        totalAdditions: lines + 20,
        totalDeletions: 10,
        filesChanged: 3,
        isSpike: false,
        isMassiveFirst: false,
        touchedFiles: ["src/page.tsx"],
      };
    }
  );

  const humanCheck = evaluateTemporalAndAntiBypass(
    humanCommits,
    {
      subsequentMaxLines: 1200,
      rollingWindowMinutes: 20,
      rollingWindowMaxLines: 2500,
    },
    "2026-12-16T04:20:00Z"
  );

  assert.equal(humanCheck.temporalFlags.length, 0);
  assert.equal(humanCheck.temporalAnalysis.scriptedCommitSuspect, false);
  assert.equal(humanCheck.temporalAnalysis.temporalAnomalyScore, 0);
});

test("classifyTeamStatus enforces FLAGGED, WARNING, and CLEAN precedence", () => {
  const liveDeploy = {
    url: "https://example.com",
    checkedAt: "",
    statusCode: 200,
    statusLabel: "200 OK",
    isLive: true,
    responseTimeMs: 100,
  };
  const downDeploy = {
    ...liveDeploy,
    isLive: false,
    statusCode: 502,
    statusLabel: "502",
  };

  assert.equal(classifyTeamStatus([], liveDeploy), "CLEAN");
  assert.equal(classifyTeamStatus(["STRIKE_1_WARNING"], liveDeploy), "WARNING");
  assert.equal(classifyTeamStatus([], downDeploy), "WARNING");
  assert.equal(
    classifyTeamStatus(["INVALID_2ND_COMMIT"], liveDeploy),
    "FLAGGED"
  );
  assert.equal(
    classifyTeamStatus(["INHUMAN_COMMIT_CADENCE"], liveDeploy),
    "FLAGGED"
  );
});

test("CSV/TSV parser, demo dataset, and risk-sorted CSV export work end-to-end", () => {
  const csv = [
    "team_name, ps_id, repo_url, deployed_url",
    "Alpha Team, PS-AI-01, https://github.com/alpha/app, https://alpha.vercel.app",
    "Beta Team\tPS-FIN-02\thttps://github.com/beta/fin\thttps://beta.vercel.app",
  ].join("\n");

  const parsed = parseTeamsCsvOrTsv(csv);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].team_name, "Alpha Team");
  assert.equal(parsed[1].ps_id, "PS-FIN-02");

  const demo = createDemoDataset();
  assert.equal(demo.length, 15);
  const duped = applyCrossTeamDuplicateDetection(demo);
  const dupTeams = duped.filter((t) => t.flags.includes("DUPLICATE_REPO"));
  assert.equal(dupTeams.length, 2);

  const scriptSlicers = demo.find((t) => t.team_name === "ScriptSlicers");
  assert.ok(scriptSlicers);
  assert.equal(scriptSlicers.temporalAnalysis.scriptedCommitSuspect, true);
  assert.equal(scriptSlicers.status, "FLAGGED");

  const neuralPulse = demo.find((t) => t.team_name === "NeuralPulse");
  assert.ok(neuralPulse);
  assert.equal(neuralPulse.temporalAnalysis.scriptedCommitSuspect, false);
  assert.equal(neuralPulse.status, "CLEAN");

  const exportedCsv = buildAuditCsv(demo);
  const lines = exportedCsv.split("\r\n");
  assert.match(lines[1], /^1,FLAGGED,/);
  assert.match(exportedCsv, /ScriptSlicers/);
  assert.match(exportedCsv, /FLAGGED_2_STRIKES/);
});
