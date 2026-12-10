const path = require("path");
const express = require("express");
const healthRouter = require("./routes/health");
const { createItemsRouter } = require("./routes/items");
const { createMatchesRouter } = require("./routes/matches");
const { createClaimsRouter } = require("./routes/claims");
const { resolveDataDir } = require("./services/storageService");

/**
 * Configures middleware, security headers, static asset serving, API routes,
 * and error handling onto an existing Express app instance.
 */
function configureApp(app, options = {}) {
  const dataDir = resolveDataDir(options.dataDir);

  // Trust the first proxy (Vercel / Cloud Run) so req.ip reflects client IP
  app.set("trust proxy", 1);

  // Basic security headers for all responses
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=()"
    );
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' blob:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
    );
    next();
  });

  // Parse JSON request bodies safely
  app.use(express.json({ limit: "1mb" }));

  // Serve static frontend files from /public
  const publicDir = path.join(__dirname, "..", "public");
  app.use(express.static(publicDir));

  // Serve locally uploaded item images safely
  const uploadsDir = path.join(dataDir, "uploads");
  app.use(
    "/uploads",
    express.static(uploadsDir, {
      dotfiles: "deny",
      index: false
    })
  );

  // API routes
  app.use("/api/health", healthRouter);
  app.use("/api/items", createItemsRouter({ dataDir }));
  app.use(
    "/api/matches",
    createMatchesRouter({
      dataDir,
      apiKey: options.geminiApiKey,
      geminiClient: options.geminiClient
    })
  );
  app.use(
    "/api/claims",
    createClaimsRouter({
      dataDir,
      reviewerCode: options.reviewerCode,
      authRateLimit: options.authRateLimit
    })
  );

  // Return clean JSON 404 for unknown /api routes
  app.use("/api", (req, res) => {
    res.status(404).json({
      error: "API endpoint not found",
      path: req.originalUrl
    });
  });

  // Central error handler so unexpected errors never leak stack traces in production
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed") {
      return res.status(400).json({
        error: "Invalid JSON request body."
      });
    }
    console.error("Unhandled server error:", err.message);
    return res.status(err.status || 500).json({
      error: err.publicMessage || "Something went wrong on the server."
    });
  });

  return app;
}

/**
 * Builds and configures a fresh Express application without binding a port,
 * making it easy to run locally or import in automated tests.
 */
function createApp(options = {}) {
  const app = express();
  return configureApp(app, options);
}

module.exports = { configureApp, createApp };
