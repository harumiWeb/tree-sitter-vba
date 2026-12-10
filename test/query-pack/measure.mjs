// Real-process failure tests exercise this entrypoint and its machine status.
import { writeFileSync } from "node:fs";
import { observePack } from "./runtime.mjs";
let report;
try {
  report = { ...observePack(process.argv[2]), exit_status: 0 };
} catch (error) {
  report = { error: error.message, raw: error.raw ?? null, exit_status: 2 };
}
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(report, null, 2) + "\n");
else console.log(JSON.stringify(report));
process.exitCode = report.exit_status;
