import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

dotenv.config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });

const { default: app } = await import("./app.js");
const { env } = await import("./config/env.js");
const { prisma } = await import("./utils/db.js");

const PORT = Number(env.PORT);

let pricingJobs: { close: () => Promise<void> } | undefined;
if (env.EOD_PRICE_JOBS_ENABLED === 'true') {
  try {
    const { startDevicePricingJobs } = await import('./workers/devicePricing.worker.js');
    pricingJobs = await startDevicePricingJobs();
  } catch (error) {
    // Device-price scheduling is optional infrastructure. The API must remain
    // available for login and normal operations when Redis is offline.
    console.error('[EOD pricing] scheduler unavailable; scheduled price updates are paused', error);
  }
}

if (process.env.REVENUE_JOBS_ENABLED === 'true') {
  try {
    const { startRevenueJobs } = await import('./workers/Revenue/revenue.worker.js');
    const jobs = await startRevenueJobs();
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, async () => { await jobs.close(); await pricingJobs?.close(); process.exit(0); });
    }
  } catch (error) {
    console.error('[Revenue] scheduler unavailable; scheduled revenue updates are paused', error);
  }
}

if (pricingJobs && process.env.REVENUE_JOBS_ENABLED !== 'true') {
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, async () => { await pricingJobs?.close(); process.exit(0); });
  }
}

app.listen(PORT, env.HOST,()=>{
    console.log(`Server Running on ${PORT}`);
})

// Warm the hosted database connection during startup so the first web request
// does not pay the connection-handshake latency. This is read-only and does not
// change request logic or response contracts.
void prisma.$queryRaw`SELECT 1`.then(
  () => console.log('[Database] connection warmed'),
  error => console.error('[Database] warmup failed; requests will retry on demand', error instanceof Error ? error.message : String(error)),
);
