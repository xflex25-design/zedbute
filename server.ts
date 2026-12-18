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
  app.get("/api/health", async (req, res) => {
    const { getEnvVar } = await import("./server/runtimeEnv");
    const { deriveNeonEndpoints, getNeonSql, resolveNeonUrl } = await import("./server/neon");
    const { getR2Config, createR2S3Client } = await import("./server/r2");
    const r2Cfg = getR2Config();
    let r2Reachable: boolean | undefined;
    let r2CheckError: string | undefined;

    let r2Diagnostics: Record<string, unknown> | undefined;

    if (req.query.checkR2 === "1" && r2Cfg.ok) {
      const endpointHost = (() => {
        try {
          return new URL(r2Cfg.config.endpoint).hostname;
        } catch {
          return "";
        }
      })();
      const publicHost = (() => {
        try {
          return new URL(r2Cfg.config.publicUrl).hostname;
        } catch {
          return "";
        }
      })();
      const hostLabels = endpointHost.split(".");
      r2Diagnostics = {
        accountIdIs32Hex: /^[0-9a-f]{32}$/i.test(r2Cfg.config.accountId),
        accountIdLength: r2Cfg.config.accountId.length,
        accountIdEqualsAccessKey: r2Cfg.config.accountId === r2Cfg.config.accessKeyId,
        accessKeyLength: r2Cfg.config.accessKeyId.length,
        secretKeyLength: r2Cfg.config.secretAccessKey.length,
        endpointLabelCount: hostLabels.length,
        endpointIsStandardR2: /^[0-9a-f]{32}\.r2\.cloudflarestorage\.com$/i.test(endpointHost),
        endpointHasEuJurisdiction: /\.eu\.r2\.cloudflarestorage\.com$/i.test(endpointHost),
        publicUrlLooksLikeS3Api: /r2\.cloudflarestorage\.com$/i.test(publicHost),
      };

      try {
        const tls = await import("node:tls");
        const probeTls = (host: string, opts: { minVersion?: any; maxVersion?: any } = {}) =>
          new Promise<{ ok: boolean; err?: string; validTo?: string }>((resolve) => {
            const sock = tls.connect(
              443,
              host,
              { servername: host, rejectUnauthorized: false, ...opts },
              () => {
                const cert = sock.getPeerCertificate();
                sock.end();
                resolve({ ok: true, validTo: cert?.valid_to });
              }
            );
            sock.on("error", (e: any) => resolve({ ok: false, err: e?.code || e?.message }));
            sock.setTimeout(3000, () => {
              sock.destroy();
              resolve({ ok: false, err: "timeout" });
            });
          });
        r2Diagnostics.tlsStandardProbe = await probeTls(endpointHost);
        r2Diagnostics.tls12Probe = await probeTls(endpointHost, { minVersion: "TLSv1.2", maxVersion: "TLSv1.2" });
        r2Diagnostics.tlsEuProbe = await probeTls(`${r2Cfg.config.accountId}.eu.r2.cloudflarestorage.com`);
      } catch {
        // ignore
      }

      try {
        const pubRes = await fetch(r2Cfg.config.publicUrl, { method: "HEAD" });
        r2Diagnostics.publicUrlHeadStatus = pubRes.status;
      } catch (pubErr: any) {
        r2Diagnostics.publicUrlHeadError = pubErr?.message || String(pubErr);
      }

      try {
        const { HeadBucketCommand, ListObjectsV2Command } = await import("@aws-sdk/client-s3");
        const client = createR2S3Client(r2Cfg.config);
        try {
          await client.send(new HeadBucketCommand({ Bucket: r2Cfg.config.bucketName }));
          r2Reachable = true;
        } catch (headErr: any) {
          r2Reachable = false;
          try {
            await client.send(new ListObjectsV2Command({ Bucket: r2Cfg.config.bucketName, MaxKeys: 1 }));
            r2Reachable = true;
          } catch (listErr: any) {
            const activeErr = listErr || headErr;
            const statusCode = activeErr?.$metadata?.httpStatusCode;
            const prefix = activeErr?.name ? `${activeErr.name}: ` : "";
            const msg = activeErr?.message || "Bucket check failed";
            r2CheckError = statusCode ? `${prefix}${msg} (HTTP ${statusCode})` : `${prefix}${msg}`;
          }
        }
      } catch (err: any) {
        r2Reachable = false;
        r2CheckError = err?.name ? `${err.name}: ${err?.message || "Bucket check failed"}` : String(err?.message || "Bucket check failed");
      }
    }

    res.json({
      status: "ok",
      service: "Zedbute Music Distribution Engine",
      time: new Date().toISOString(),
      readiness: {
        adminLoginConfigured: Boolean(getEnvVar("ADMIN_EMAIL") && getEnvVar("ADMIN_PASSWORD")),
        databaseConfigured: Boolean(getNeonSql()),
        neonAuthConfigured: Boolean(deriveNeonEndpoints(resolveNeonUrl())),
        r2Configured: r2Cfg.ok,
        ...(r2Cfg.ok ? {} : { r2ConfigError: r2Cfg.error }),
        ...(r2Reachable !== undefined ? { r2Reachable } : {}),
        ...(r2CheckError ? { r2CheckError } : {}),
        ...(r2Diagnostics ? { r2Diagnostics } : {}),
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
