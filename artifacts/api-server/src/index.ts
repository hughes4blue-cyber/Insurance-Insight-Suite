import app from "./app";
import { logger } from "./lib/logger";
import { seedIfEmpty } from "./lib/demo-seed";
import { startCampaignScheduler } from "./lib/campaigns";
import { importLiveHubSpotBrokers } from "./lib/broker-import";
import { startRevenueSyncScheduler } from "./lib/revenue-sync";
import { reconcileRevenueImport } from "./routes/revenue-imports";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  startCampaignScheduler();
  startRevenueSyncScheduler(reconcileRevenueImport);

  seedIfEmpty()
    .then((counts) => {
      if (counts) {
        logger.info({ counts }, "Demo data seeded on startup (empty database)");
      }
    })
    .catch((err) => {
      logger.error({ err }, "Failed to seed demo data on startup");
    });

  importLiveHubSpotBrokers().catch((err) => {
    logger.error({ err }, "Failed to import live broker data");
  });
});
