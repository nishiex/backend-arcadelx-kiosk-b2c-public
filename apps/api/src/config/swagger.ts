import swaggerJsdoc from "swagger-jsdoc";
import { env } from "./env";
import { buildDocumentedPaths } from "./openapi-routes";

const swaggerOptions: swaggerJsdoc.Options = {
  definition: {
    openapi: "3.0.0",
    info: {
      title: "ArcadeLX Kiosk B2C API",
      version: "1.0.0",
      description:
        "Interactive API documentation for the ArcadeLX Kiosk B2C Express backend. " +
        "Most endpoints authenticate via the `access_token` HTTP-only cookie set by `POST /api/auth/login`.",
    },
    servers: [
      {
        // Relative URL keeps Swagger on the exact origin used to open the UI
        // (localhost vs 127.0.0.1), which is required for browser cookie reuse.
        url: "/",
        description: "Current API origin",
      },
    ],
    components: {
      securitySchemes: {
        cookieAuth: {
          type: "apiKey",
          in: "cookie",
          name: "access_token",
          description: "HTTP-only JWT cookie set by POST /api/auth/login",
        },
        refreshCookie: {
          type: "apiKey",
          in: "cookie",
          name: "refresh_token",
          description: "HTTP-only refresh cookie scoped to /api/auth/refresh",
        },
        internalApiKey: {
          type: "apiKey",
          in: "header",
          name: "X-Internal-Api-Key",
          description: "Server-to-server key for /api/internal/* routes",
        },
      },
    },
    tags: [
      "Health", "Auth", "Members", "Network", "Agreements", "Kiosks", "Workflows",
      "Analytics", "Notifications", "Geo", "Internal APIs", "Orders", "Revenue",
      "IP Parties", "IP Games", "IP Revenue", "IP Settlements", "Admin Gateways",
      "Ads", "Banner Ads", "Devices", "Reports", "Audit Logs",
    ].map((name) => ({ name })),
    paths: buildDocumentedPaths(),
  },
  apis: [
    "./src/app.ts",
    "./src/routes/**/*.ts",
    "./src/IP/routes/**/*.ts",
  ],
};

export const swaggerSpec = swaggerJsdoc(swaggerOptions);
