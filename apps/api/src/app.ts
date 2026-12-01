import type {Request,Response} from "express"
import express, { urlencoded } from "express";
import cors from "cors";
import helmet from "helmet";
import { prisma } from "./utils/db"
import { errorHandler } from "./utils/errorHandler";
import { ApiResponse } from "./utils/ApiResponse";
import { ApiError } from "./utils/ApiError";
import cookieParser from "cookie-parser";
import authRoutes from './routes/auth.routes';
import memberRoutes from "./routes/member.routes";
import networkRoutes from "./routes/Network/network.routes"
import agreementRoutes from "./routes/Agreements/agreement.routes"
import kioskRoutes from './routes/Kiosk/kiosk.routes';
import internalRoutes from './routes/Internal/internal.routes';
import orderRoutes from './routes/Orders/order.route'
import revenueRoutes from './routes/Revenue/revenue.routes';
import adminGatewayRoutes from './routes/Admin/gateway.routes';
import adsRoutes from './routes/Admin/ads.routes';
import bannerAdsRoutes from './routes/Admin/banner-ads.routes';
import deviceRoutes from './routes/Admin/device.routes';
import reportsRoutes from './routes/Reports/reports.routes';
import auditRoutes from './routes/Audit/audit.routes';
import workflowRoutes from './routes/Workflow/workflow.routes';
import analyticsRoutes from './routes/Analytics/analytics.routes';
import notificationsRoutes from './routes/notifications.routes';
import geoRoutes from './routes/Geo/geo.routes';
import ipRoutes from './IP/routes/registerRoute';
import ipGameRoutes from './IP/routes/IpGamesRoutes';
import ipRevenueRoutes from './IP/routes/ipRevenue.routes';
import ipSettlementRoutes from './IP/routes/ipSettlement.routes';
import { writeAuditLog } from './services/audit-log.service';
import { env } from "./config/env";
import swaggerUi from "swagger-ui-express";
import { swaggerSpec } from "./config/swagger";

// Cross-origin access matters when the browser calls this API directly (another
// port, a LAN address, a separate frontend host) instead of going through the
// Next.js /api proxy. Cookie auth requires `credentials: true`, and that forbids
// the wildcard origin, so the allowlist is explicit: CORS_ORIGINS plus, in
// development, any localhost or private-network origin.
const configuredOrigins = new Set(
  (env.CORS_ORIGINS ?? "").split(",").map((value) => value.trim()).filter(Boolean),
);
const localOrPrivateOrigin =
  /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(?::\d{1,5})?$/;

function isAllowedOrigin(origin: string) {
  if (configuredOrigins.has(origin)) return true;
  return env.NODE_ENV !== "production" && localOrPrivateOrigin.test(origin);
}

const app = express();

// This API runs behind the TLS-terminating reverse proxy that serves the console.
// Without this, Express reports `req.protocol` as http and `req.secure` as false for
// requests the browser made over https, and `req.ip` (used by the audit log) becomes
// the proxy's address. Downloads are served from this process, so the scheme the app
// believes it is on has to match the scheme the browser used.
app.set('trust proxy', 1);

app.use(cors({
  origin(origin, callback) {
    // Same-origin, curl and server-to-server calls send no Origin header.
    if (!origin) return callback(null, false);
    return callback(null, isAllowedOrigin(origin));
  },
  credentials: true,
  methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "X-Internal-Api-Key"],
  // Cross-origin downloads read the filename from this header.
  exposedHeaders: ["Content-Disposition"],
  maxAge: 600,
}));
app.use(helmet());

app.use(express.json());
app.use(urlencoded({extended:true}))
app.use(cookieParser());
// Capture completed write requests after authentication/membership middleware has
// populated the request context, while never recording audit-log reads themselves.
app.use((req, res, next) => {
  res.once('finish', () => {
    void writeAuditLog(req, res).catch((error) => {
      console.error('[audit-log] write failed:', error instanceof Error ? error.message : String(error));
    });
  });
  next();
});
//routes
app.use("/api/auth",authRoutes)
app.use("/api/members",memberRoutes)
app.use('/api/network', networkRoutes);
app.use('/api/agreements', agreementRoutes);
app.use('/api/kiosks', kioskRoutes);
app.use('/api/workflows', workflowRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/geo', geoRoutes);
// Crucial: These routes bypass standard JWT auth because they are server-to-server
    app.use('/api/internal', internalRoutes);

app.use("/api/orders",orderRoutes)
app.use('/api/revenue', revenueRoutes);
// IP parties: onboarding and read-only royalty views; Company alone writes agreements and games.
app.use('/api/ip', ipRoutes);
app.use('/api/ip', ipGameRoutes);
app.use('/api/ip/revenue', ipRevenueRoutes);
app.use('/api/ip/settlements', ipSettlementRoutes);
// Payment-gateway administration (proxied to Mothership). Session-authenticated and
// limited to COMPANY OWNER/ADMIN inside the router.
app.use('/api/admin/gateways', adminGatewayRoutes);
// Regular Ads management, backed by Mothership's /api/v1/ads API.
app.use('/api/ads', adsRoutes);
app.use('/api/v1/ads', adsRoutes);
// Banner Ads administration (proxied to Mothership). Session-authenticated and
// limited to COMPANY OWNER/ADMIN inside the router.
app.use('/api/banner-ads', bannerAdsRoutes);
app.use('/api/v1/banner-ads', bannerAdsRoutes);
// Device fleet and per-device game pricing (proxied to Mothership). Reads are open to
// COMPANY/DISTRIBUTOR/PARTNER; the price write is limited to COMPANY OWNER/ADMIN inside
// the router, because it changes what a live kiosk charges.
app.use('/api/devices', deviceRoutes);
app.use('/api/v1/devices', deviceRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/audit-logs', auditRoutes);
if (env.NODE_ENV !== "production") {
  app.get("/api-docs.json", (_req: Request, res: Response) => {
    return res.json(swaggerSpec);
  });
  app.use(
    "/api-docs",
    (_req: Request, res: Response, next) => {
      res.removeHeader("Content-Security-Policy");
      next();
    },
    swaggerUi.serve,
    swaggerUi.setup(swaggerSpec, {
      swaggerOptions: {
        withCredentials: true,
      },
    }),
  );
}

//Health Endpoints
/**
 * @openapi
 * /health:
 *   get:
 *     summary: API health check
 *     tags: [Health]
 *     responses:
 *       200:
 *         description: API server is running
 */
app.get("/health",(req:Request,res:Response)=>
{
    return res.status(200).json(new ApiResponse(200, "OK"));
})

/**
 * @openapi
 * /health/db:
 *   get:
 *     summary: Database connectivity check
 *     tags: [Health]
 *     responses:
 *       200:
 *         description: PostgreSQL database is connected
 *       503:
 *         description: Database disconnected
 */
app.get("/health/db",async(req:Request,res:Response)=>
{
    try{
        await prisma.$queryRaw`SELECT 1`;
        return res.status(200).json(new ApiResponse(200, "Database Connected!"));
    }
    catch(err)
    {
        console.error('Database health check failed:', err);
        throw new ApiError(503,"Erro!,Database Disconnected!");
    }
})

//Global Error Handler
app.use(errorHandler);

export default app;
