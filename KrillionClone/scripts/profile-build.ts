import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

const MS_PER_SECOND = 1000;
const BYTES_PER_MB = 1024 * 1024;
const BAR_WIDTH = 24;
const ANSI_ESCAPE_REGEX = /\x1B\[[0-9;]*[a-zA-Z]/g;

interface BuildPhase {
  label: string;
  durationMs: number;
}

interface PhaseEvent {
  label: string;
  startRegex: RegExp;
  doneRegex?: RegExp;
}

const PHASE_EVENTS: PhaseEvent[] = [
  {
    label: "Load next.config.ts",
    startRegex: /Running next\.config\.\w+ took ([\d.]+)(ms|s)/,
    doneRegex: /Running next\.config\.\w+ took ([\d.]+)(ms|s)/,
  },
  {
    label: "Compile application",
    startRegex: /Creating an optimized production build/,
    doneRegex: /Compiled successfully in ([\d.]+)(ms|s)/,
  },
  {
    label: "TypeScript typecheck",
    startRegex: /Running TypeScript|Finished TypeScript/,
    doneRegex: /Finished TypeScript in ([\d.]+)(ms|s)/,
  },
  {
    label: "Collect page data",
    startRegex: /Collecting page data/,
    doneRegex: /Collecting page data.*? in ([\d.]+)(ms|s)/,
  },
  {
    label: "Generate static pages",
    startRegex: /Generating static pages/,
    doneRegex: /Generating static pages.*? in ([\d.]+)(ms|s)/,
  },
  {
    label: "Collect build traces",
    startRegex: /Collecting build traces/,
    doneRegex: /Collecting build traces in ([\d.]+)(ms|s)/,
  },
  {
    label: "Finalize optimization",
    startRegex: /Finalizing page optimization/,
    doneRegex: /Finalizing page optimization in ([\d.]+)(ms|s)/,
  },
];

function parseDurationMs(value: string, unit: string): number {
  const numeric = parseFloat(value);
  if (!Number.isFinite(numeric)) return 0;
  return unit === "s" ? numeric * MS_PER_SECOND : numeric;
}

function formatDuration(ms: number): string {
  if (ms >= MS_PER_SECOND) {
    return `${(ms / MS_PER_SECOND).toFixed(2)}s`;
  }
  return `${Math.round(ms)}ms`;
}

function getDirectorySizeBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  const stack = [dirPath];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile()) {
        try {
          total += fs.statSync(fullPath).size;
        } catch {
          // Ignore transient files
        }
      }
    }
  }

  return total;
}

function buildPhaseReport(
  rawOutput: string,
  observedStarts: Map<string, number>,
  endMs: number
): BuildPhase[] {
  const clean = rawOutput.replace(ANSI_ESCAPE_REGEX, "");
  const phases: BuildPhase[] = [];

  for (let i = 0; i < PHASE_EVENTS.length; i++) {
    const event = PHASE_EVENTS[i];
    const doneMatch = event.doneRegex ? clean.match(event.doneRegex) : null;
    if (doneMatch && doneMatch[1] && doneMatch[2]) {
      phases.push({
        label: event.label,
        durationMs: parseDurationMs(doneMatch[1], doneMatch[2]),
      });
      continue;
    }

    const startedAt = observedStarts.get(event.label);
    if (startedAt === undefined) continue;

    // Fallback for non-TTY output where Next.js omits the trailing duration:
    // measure elapsed wall-clock until the next observed phase starts (or build ends).
    let nextStart = endMs;
    for (let j = i + 1; j < PHASE_EVENTS.length; j++) {
      const candidate = observedStarts.get(PHASE_EVENTS[j].label);
      if (candidate !== undefined && candidate >= startedAt) {
        nextStart = candidate;
        break;
      }
    }
    phases.push({
      label: event.label,
      durationMs: Math.max(0, nextStart - startedAt),
    });
  }

  return phases;
}

function renderBar(ratio: number): string {
  const clamped = Math.max(0, Math.min(1, ratio));
  const filled = Math.round(clamped * BAR_WIDTH);
  return "█".repeat(filled) + "░".repeat(BAR_WIDTH - filled);
}

function printReport(
  phases: BuildPhase[],
  totalWallMs: number,
  isCleanBuild: boolean,
  nextDirSizeBytes: number
): void {
  const modeLabel = isCleanBuild ? "COLD (.next cleared)" : "WARM (incremental cache)";
  const sizeMb = (nextDirSizeBytes / BYTES_PER_MB).toFixed(1);

  console.log("\n======================================================================");
  console.log(`  BUILD PROFILE SUMMARY — ${modeLabel}`);
  console.log("======================================================================");

  if (phases.length === 0) {
    console.log("  No Next.js phase timings matched in build output.");
  } else {
    const maxPhaseMs = Math.max(...phases.map((p) => p.durationMs), 1);
    for (const phase of phases) {
      const pct = totalWallMs > 0 ? (phase.durationMs / totalWallMs) * 100 : 0;
      const labelCol = phase.label.padEnd(24);
      const timeCol = formatDuration(phase.durationMs).padStart(8);
      const pctCol = `${pct.toFixed(1)}%`.padStart(6);
      const bar = renderBar(phase.durationMs / maxPhaseMs);
      console.log(`  ${labelCol} ${timeCol}  (${pctCol})  ${bar}`);
    }
  }

  console.log("----------------------------------------------------------------------");
  console.log(`  Total Wall-Clock Time : ${formatDuration(totalWallMs)}`);
  console.log(`  .next Directory Size  : ${sizeMb} MB`);
  console.log("======================================================================\n");
}

async function main(): Promise<void> {
  const isCleanBuild = process.argv.includes("--clean");
  const isVerbose = process.argv.includes("--verbose");
  const projectRoot = process.cwd();
  const nextDir = path.join(projectRoot, ".next");

  if (isCleanBuild && fs.existsSync(nextDir)) {
    console.log("[Profile] Clearing .next directory for cold build...");
    fs.rmSync(nextDir, { recursive: true, force: true });
  }

  console.log(
    `[Profile] Running \`npm run build\` (${isCleanBuild ? "cold" : "warm"})...`
  );

  const startMs = performance.now();
  const child = spawn("npm", ["run", "build"], {
    cwd: projectRoot,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  const handleSignal = (signal: NodeJS.Signals) => {
    child.kill(signal);
  };
  process.once("SIGINT", handleSignal);
  process.once("SIGTERM", handleSignal);

  let combinedOutput = "";
  const observedStarts = new Map<string, number>();

  const recordChunk = (text: string) => {
    combinedOutput += text;
    const now = performance.now();
    const cleanChunk = text.replace(ANSI_ESCAPE_REGEX, "");
    for (const event of PHASE_EVENTS) {
      if (!observedStarts.has(event.label) && event.startRegex.test(cleanChunk)) {
        observedStarts.set(event.label, now);
      }
    }
  };

  child.stdout.on("data", (chunk: Buffer) => {
    const text = chunk.toString();
    recordChunk(text);
    if (isVerbose) process.stdout.write(text);
  });

  child.stderr.on("data", (chunk: Buffer) => {
    const text = chunk.toString();
    recordChunk(text);
    if (isVerbose) process.stderr.write(text);
  });

  const exitCode = await new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });

  const endMs = performance.now();
  const totalWallMs = endMs - startMs;

  if (exitCode !== 0) {
    if (!isVerbose) {
      process.stderr.write(combinedOutput);
    }
    console.error(
      `\n[Profile] Build failed with exit code ${exitCode} after ${formatDuration(totalWallMs)}.`
    );
    process.exit(exitCode);
  }

  const phases = buildPhaseReport(combinedOutput, observedStarts, endMs);
  const nextDirSizeBytes = getDirectorySizeBytes(nextDir);
  printReport(phases, totalWallMs, isCleanBuild, nextDirSizeBytes);
}

main().catch((err) => {
  console.error("[Profile] Unexpected error:", err);
  process.exit(1);
});
