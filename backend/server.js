// LedgerSense API server.
// Built with Node's built-in `http` module only — no Express, no npm install
// required. This keeps the project runnable anywhere Node is installed,
// which matters for a demo/grading environment where `npm install` may not
// be guaranteed to succeed.

import http from "http";
import fs from "fs";
import nodePath from "path";
import { fileURLToPath } from "url";
import { dataStore } from "./db.js";
import { scoreTransactions, aiIntegrationMode } from "./anomalyService.js";
import { hashPassword, verifyPassword, generateToken, verifyToken } from "./auth.js";

const PORT = process.env.PORT || 4000;

// Directory containing the built frontend (Vite's `dist` output), copied here
// at container build time. Not present in local dev, where the Vite dev
// server (port 5173) serves the frontend instead.
const __dirname = nodePath.dirname(fileURLToPath(import.meta.url));
const STATIC_DIR = nodePath.join(__dirname, "public");
const HAS_STATIC_BUILD = fs.existsSync(STATIC_DIR);

const STATIC_MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

// Serves the built frontend for any GET request that isn't an /api route.
// Falls back to index.html for any unmatched path so client-side routing
// (if added later) keeps working. Guards against path traversal by
// resolving the final path and confirming it stays within STATIC_DIR.
function serveStaticFile(req, res) {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  let relativePath = url.pathname === "/" ? "/index.html" : url.pathname;
  let filePath = nodePath.normalize(nodePath.join(STATIC_DIR, relativePath));

  if (!filePath.startsWith(STATIC_DIR)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = nodePath.join(STATIC_DIR, "index.html");
  }

  const ext = nodePath.extname(filePath);
  const contentType = STATIC_MIME_TYPES[ext] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": contentType });
  fs.createReadStream(filePath).pipe(res);
}

// Seed the demo user's password hash at startup ("password123")
dataStore.users[0].passwordHash = hashPassword("password123");

// Restricting CORS to known frontend origins is defense-in-depth here (this
// API uses Bearer tokens, not cookies, so it isn't CSRF-vulnerable the way a
// cookie-authenticated API would be) but it still limits which sites can
// make browser-based requests against this API at all.
const ALLOWED_ORIGINS = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173"
]);

function makeSendJson(requestOrigin) {
  const origin = ALLOWED_ORIGINS.has(requestOrigin) ? requestOrigin : "http://localhost:5173";
  return function sendJson(res, status, body) {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS"
    });
    res.end(JSON.stringify(body));
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    let tooLarge = false;
    const MAX_BODY_BYTES = 100_000; // 100KB is generous for this API's payloads
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > MAX_BODY_BYTES) {
        tooLarge = true;
        req.destroy();
      }
    });
    req.on("end", () => {
      if (tooLarge) return reject(Object.assign(new Error("Request body too large"), { statusCode: 413 }));
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch {
        reject(Object.assign(new Error("Invalid JSON body"), { statusCode: 400 }));
      }
    });
    req.on("error", (err) => reject(Object.assign(err, { statusCode: 400 })));
  });
}

function getAuthUser(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return null;
  try {
    return verifyToken(header.slice("Bearer ".length));
  } catch {
    return null;
  }
}

// Basic input sanitization: strips characters with no legitimate use in these
// fields (control characters, angle brackets that could enable stored XSS if
// this data is ever rendered outside of React's default escaping) and caps
// length so a single field can't be used to bloat memory or storage.
function sanitizeText(value, maxLength = 200) {
  if (typeof value !== "string") return value;
  return value
    .replace(/[<>]/g, "")
    .replace(/[\x00-\x1F\x7F]/g, "") // eslint-disable-line no-control-regex
    .trim()
    .slice(0, maxLength);
}

// In-memory login rate limiter: tracks failed attempts per email, with a
// short lockout after repeated failures. This is a minimal defense against
// brute-force credential guessing; a production deployment would use a
// shared store (e.g. Redis) so limits hold across multiple server instances.
const loginAttempts = new Map(); // email -> { count, lockedUntil }
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MS = 60_000;

function checkLoginRateLimit(email) {
  const record = loginAttempts.get(email);
  if (!record) return { allowed: true };
  if (record.lockedUntil && record.lockedUntil > Date.now()) {
    return { allowed: false, retryAfterMs: record.lockedUntil - Date.now() };
  }
  return { allowed: true };
}

function recordLoginFailure(email) {
  const record = loginAttempts.get(email) || { count: 0, lockedUntil: 0 };
  record.count += 1;
  if (record.count >= MAX_LOGIN_ATTEMPTS) {
    record.lockedUntil = Date.now() + LOCKOUT_MS;
    record.count = 0;
  }
  loginAttempts.set(email, record);
}

function recordLoginSuccess(email) {
  loginAttempts.delete(email);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;
  const method = req.method;
  const sendJson = makeSendJson(req.headers.origin);

  if (method === "OPTIONS") {
    return sendJson(res, 204, {});
  }

  try {
    // ---- Health check ----
    if (path === "/api/health" && method === "GET") {
      return sendJson(res, 200, { status: "ok", aiIntegrationMode, timestamp: new Date().toISOString() });
    }

    // ---- Auth: login ----
    if (path === "/api/auth/login" && method === "POST") {
      const { email, password } = await readBody(req);
      if (!email || !password) {
        return sendJson(res, 400, { error: "Email and password are required" });
      }
      const rateLimit = checkLoginRateLimit(email);
      if (!rateLimit.allowed) {
        return sendJson(res, 429, {
          error: `Too many failed login attempts. Try again in ${Math.ceil(rateLimit.retryAfterMs / 1000)} seconds.`
        });
      }
      const user = dataStore.users.find((u) => u.email === email);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        recordLoginFailure(email);
        return sendJson(res, 401, { error: "Invalid email or password" });
      }
      recordLoginSuccess(email);
      const token = generateToken(user);
      return sendJson(res, 200, {
        token,
        user: { id: user.id, name: user.name, email: user.email, business: user.business, sensitivity: user.sensitivity }
      });
    }

    // ---- Auth: me ----
    if (path === "/api/auth/me" && method === "GET") {
      const authUser = getAuthUser(req);
      if (!authUser) return sendJson(res, 401, { error: "Missing or invalid Authorization header" });
      const user = dataStore.users.find((u) => u.id === authUser.id);
      if (!user) return sendJson(res, 404, { error: "User not found" });
      return sendJson(res, 200, { id: user.id, name: user.name, email: user.email, business: user.business, sensitivity: user.sensitivity });
    }

    // All routes below require auth
    const authUser = getAuthUser(req);
    if (path.startsWith("/api/transactions") || path.startsWith("/api/anomalies") || path.startsWith("/api/settings")) {
      if (!authUser) return sendJson(res, 401, { error: "Missing or invalid Authorization header" });
    }

    // ---- Transactions: list ----
    if (path === "/api/transactions" && method === "GET") {
      const userTxns = dataStore.transactions.filter((t) => t.userId === authUser.id);
      return sendJson(res, 200, userTxns);
    }

    // ---- Transactions: create ----
    if (path === "/api/transactions" && method === "POST") {
      const body = await readBody(req);
      const { vendorName, amount, category, date, description } = body;
      if (!vendorName || amount === undefined || !category || !date) {
        return sendJson(res, 400, { error: "vendorName, amount, category, and date are required" });
      }
      if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
        return sendJson(res, 400, { error: "amount must be a positive number" });
      }
      const MAX_AMOUNT = 10_000_000; // sanity ceiling; a legitimate SMB expense won't exceed this
      if (amount > MAX_AMOUNT) {
        return sendJson(res, 400, { error: `amount must not exceed $${MAX_AMOUNT.toLocaleString()}` });
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(date).getTime())) {
        return sendJson(res, 400, { error: "date must be a valid date in YYYY-MM-DD format" });
      }
      const cleanVendorName = sanitizeText(vendorName, 120);
      const cleanCategory = sanitizeText(category, 60);
      const cleanDescription = sanitizeText(description || "", 300);
      if (!cleanVendorName || !cleanCategory) {
        return sendJson(res, 400, { error: "vendorName and category cannot be empty after sanitization" });
      }
      const vendor = dataStore.vendors.find((v) => v.name === cleanVendorName) || { id: Date.now() };
      const newTxn = {
        id: dataStore.nextTxnId(),
        userId: authUser.id,
        vendorId: vendor.id,
        vendorName: cleanVendorName,
        amount,
        category: cleanCategory,
        date,
        description: cleanDescription
      };
      dataStore.transactions.push(newTxn);
      return sendJson(res, 201, newTxn);
    }

    // ---- Anomaly scan ----
    if (path === "/api/anomalies/scan" && method === "POST") {
      const userTxns = dataStore.transactions.filter((t) => t.userId === authUser.id);
      const flags = await scoreTransactions(userTxns);
      for (const flag of flags) {
        const exists = dataStore.anomalyFlags.some(
          (f) => f.transactionId === flag.transactionId && f.reasonCode === flag.reasonCode
        );
        if (!exists) {
          dataStore.anomalyFlags.push({ id: dataStore.nextFlagId(), ...flag });
        }
      }
      return sendJson(res, 200, { scanned: userTxns.length, flagsFound: flags.length, aiIntegrationMode });
    }

    // ---- Anomalies: list ----
    if (path === "/api/anomalies" && method === "GET") {
      const userTxnIds = new Set(dataStore.transactions.filter((t) => t.userId === authUser.id).map((t) => t.id));
      const flags = dataStore.anomalyFlags.filter((f) => userTxnIds.has(f.transactionId));
      const enriched = flags.map((f) => ({
        ...f,
        transaction: dataStore.transactions.find((t) => t.id === f.transactionId)
      }));
      return sendJson(res, 200, enriched);
    }

    // ---- Anomalies: update status ----
    const anomalyMatch = path.match(/^\/api\/anomalies\/(\d+)$/);
    if (anomalyMatch && method === "PATCH") {
      const { status } = await readBody(req);
      if (!["confirmed", "dismissed", "open"].includes(status)) {
        return sendJson(res, 400, { error: "status must be one of: confirmed, dismissed, open" });
      }
      const flag = dataStore.anomalyFlags.find((f) => f.id === parseInt(anomalyMatch[1]));
      if (!flag) return sendJson(res, 404, { error: "Flag not found" });
      // Ownership check: the flag's transaction must belong to the authenticated user.
      // Without this, any authenticated user could modify any other user's flags by ID.
      const owningTxn = dataStore.transactions.find((t) => t.id === flag.transactionId);
      if (!owningTxn || owningTxn.userId !== authUser.id) {
        return sendJson(res, 404, { error: "Flag not found" });
      }
      flag.status = status;
      return sendJson(res, 200, flag);
    }

    // ---- Settings: sensitivity ----
    if (path === "/api/settings/sensitivity" && method === "PATCH") {
      const { sensitivity } = await readBody(req);
      if (!["low", "medium", "high"].includes(sensitivity)) {
        return sendJson(res, 400, { error: "sensitivity must be one of: low, medium, high" });
      }
      const user = dataStore.users.find((u) => u.id === authUser.id);
      user.sensitivity = sensitivity;
      return sendJson(res, 200, { sensitivity: user.sensitivity });
    }

    // ---- Static frontend (production only) ----
    // Any GET request that didn't match an /api route above falls through
    // here to serve the built React app, rather than a JSON 404.
    if (HAS_STATIC_BUILD && method === "GET" && !path.startsWith("/api")) {
      return serveStaticFile(req, res);
    }

    return sendJson(res, 404, { error: "Not found" });
  } catch (err) {
    // Log full detail server-side only; never echo err.message or a stack trace to the client,
    // since that can leak internal implementation details to an attacker.
    console.error("Request error:", err);
    const status = err.statusCode || 500;
    const message = status < 500 ? err.message : "Internal server error";
    return sendJson(res, status, { error: message });
  }
});

server.listen(PORT, () => {
  console.log(`LedgerSense API running on http://localhost:${PORT}`);
  console.log(`AI integration mode: ${aiIntegrationMode}`);
});
