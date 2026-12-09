
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export async function writeJsonReport(
  result,
  outputPath = ".hookproof/reports/latest.json"
) {
  if (
    result === null ||
    typeof result !== "object" ||
    Array.isArray(result)
  ) {
    throw new Error("Report result must be an object");
  }

  // Build the report using structured scenario results
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    ...result,
  };

  const fullPath = resolve(outputPath);

  // Create the reports directory if it doesn't exist
  await mkdir(dirname(fullPath), {
    recursive: true,
  });

  // Save human-readable JSON
  await writeFile(
    fullPath,
    JSON.stringify(report, null, 2) + "\n",
    "utf8"
  );

  return fullPath;
}
