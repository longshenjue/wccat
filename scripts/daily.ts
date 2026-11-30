import "./load-env";
import { generateDailyReport } from "../src/lib/daily-report";
import { getDailyShareTranslationState } from "../src/lib/daily-share-copy";

async function main() {
  const report = await generateDailyReport();
  console.log(
    `[WcCAT] generated daily report ${report.reportDate}: ${report.topics.length} topics, window ${report.windowStart} -> ${report.windowEnd}, model ${report.model}, English share ${getDailyShareTranslationState(report) === "ready" ? "ready" : `${getDailyShareTranslationState(report)} (retry: npm run daily:translate)`}, ShareEn ${report.shareEn ? "ready" : "unavailable (retry: npm run daily:shareen)"}.`
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
