import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import multer from "multer";
import cors from "cors";
import { createServer as createViteServer } from "vite";
import { onceRouter } from "./server/once/routes";
import { onceWebhookHandler } from "./server/once/webhook";
import { adminAuthRouter } from "./server/adminAuth";
import { storageRouter } from "./server/storageRoutes";
import { createAppRoutesRouter } from "./server/appRoutes";
import { getAllowedOrigins } from "./server/runtimeEnv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const uploadSingleFile = multer({
  limits: { fileSize: 100 * 1024 * 1024 },
  storage: multer.memoryStorage(),
});

const uploadChunkFile = multer({
  limits: { fileSize: 10 * 1024 * 1024 },
  storage: multer.memoryStorage(),
});

async function startServer() {
  const app = express();
  const isProduction = process.env.NODE_ENV === "production";
  const port = Number(process.env.PORT) || 3000;

  app.set("trust proxy", 1);

  app.use(
    "/api",
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const allowed = getAllowedOrigins(origin);
        if (allowed.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error("CORS origin not allowed"));
      },
      credentials: true,
    })
  );

  // Capture raw body buffer on incoming requests for webhook HMAC signature verification
  app.use(
    express.json({
      verify: (req: express.Request & { rawBody?: Buffer }, _res, buf) => {
        req.rawBody = buf;
      },
      limit: "50mb",
    })
  );
  app.use(express.urlencoded({ extended: true, limit: "50mb" }));

  // Public HTTPS Distribution Release Status Webhook Endpoint
  app.post("/api/webhooks/once", onceWebhookHandler);
  app.post("/api/webhooks/distribution", onceWebhookHandler);

  // Mount Admin Login Provisioning Bridge
  app.use("/api/auth", adminAuthRouter);

  // Mount Cloudflare R2 presigned upload routes
  app.use("/api/storage", storageRouter);
  app.use("/api/r2", storageRouter);

  // Mount Lenco payment verification, claim/playlist Resend emails & transactional admin routes
  app.use("/api", createAppRoutesRouter());

  // Parse multipart uploads in Express before delegating to framework-agnostic ONCE EdgeRouter
  app.post("/api/once/upload/file", uploadSingleFile.single("file"), onceRouter);
  app.post("/api/once/upload/chunk", uploadChunkFile.single("chunk"), onceRouter);
  app.use("/api/once", onceRouter);

  // Return clean JSON errors for malformed request bodies on API endpoints
  app.use("/api", (err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && typeof err === "object" && "type" in err && (err as { type?: string }).type === "entity.parse.failed") {
      return res.status(400).json({ error: "Invalid JSON payload" });
    }
    return next(err);
  });

  // Health check endpoint
  app.get("/api/health", async (_req, res) => {
    const { getEnvVar } = await import("./server/runtimeEnv");
    const { deriveNeonEndpoints, getNeonSql, resolveNeonUrl } = await import("./server/neon");
    res.json({
      status: "ok",
      service: "Zedbute Music Distribution Engine",
      time: new Date().toISOString(),
      readiness: {
        adminLoginConfigured: Boolean(getEnvVar("ADMIN_EMAIL") && getEnvVar("ADMIN_PASSWORD")),
        databaseConfigured: Boolean(getNeonSql()),
        neonAuthConfigured: Boolean(deriveNeonEndpoints(resolveNeonUrl())),
      },
    });
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true, host: "0.0.0.0", port },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.resolve(distPath, "index.html"));
    });
  }

  app.listen(port, "0.0.0.0", () => {
    console.log(`[Zedbute Engine] Server running at http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error("[Zedbute Engine] Failed to start server:", err);
  process.exit(1);
});
