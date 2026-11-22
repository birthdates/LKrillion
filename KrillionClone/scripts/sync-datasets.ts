import fs from "node:fs";
import path from "node:path";
import { parseSyncCliArgs, runDatasetSync } from "@/lib/datasets";

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf-8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}
loadEnvLocal();

async function main() {
  const options = parseSyncCliArgs(process.argv.slice(2));

  console.log("============================================================");
  console.log("🚀 LKRILLION: PUBLIC DATASET SEEDER");
  console.log(
    `   Target: ${options.only}${options.categories ? ` (${options.categories.join(",")})` : ""} | Dry Run: ${options.dryRun}`
  );
  console.log("============================================================\n");

  const summary = await runDatasetSync(options);

  console.log("\n============================================================");
  console.log(
    summary.dryRun
      ? "🧪 Dry-run complete (zero DB writes performed)."
      : "✨ Reference datasets successfully synced!"
  );
  console.log("============================================================\n");
  process.exit(0);
}

main().catch((err) => {
  console.error("Error syncing datasets:", err);
  process.exit(1);
});
