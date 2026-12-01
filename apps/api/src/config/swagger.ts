import swaggerJsdoc from "swagger-jsdoc";
import { env } from "./env";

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
        url: `http://${env.HOST}:${env.PORT}`,
        description: "Local API server",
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
        internalApiKey: {
          type: "apiKey",
          in: "header",
          name: "X-Internal-Api-Key",
          description: "Server-to-server key for /api/internal/* routes",
        },
      },
    },
  },
  apis: [
    "./src/app.ts",
    "./src/routes/**/*.ts",
    "./src/IP/routes/**/*.ts",
  ],
};

export const swaggerSpec = swaggerJsdoc(swaggerOptions);
