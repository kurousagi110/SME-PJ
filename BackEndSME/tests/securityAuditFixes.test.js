import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

import {
  hashRefreshToken,
  verifyHmacRefreshTokenHash,
  encryptStoredSecret,
  decryptStoredSecret,
} from "../src/utils/securityHelpers.js";
import {
  generateAttendanceQrToken,
  verifyAttendanceQrToken,
} from "../src/utils/hrEssEngine.js";

const ROOT = path.resolve(import.meta.dirname, "../..");

describe("Security Audit Fixes", () => {
  it("distinguishes refresh tokens sharing the exact same first 72 bytes (no bcrypt truncation)", () => {
    const testSecret = "unit-test-refresh-secret-32-bytes-long";
    const sharedPrefix = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9." + "A".repeat(45);
    const tokenA = `${sharedPrefix}.signature_aaa_111111111111111111111`;
    const tokenB = `${sharedPrefix}.signature_bbb_222222222222222222222`;
    assert.equal(tokenA.slice(0, 72), tokenB.slice(0, 72));

    const hashedA = hashRefreshToken(tokenA, testSecret);
    assert.ok(hashedA.startsWith("hmac-sha256:"));
    assert.equal(verifyHmacRefreshTokenHash(tokenA, hashedA, testSecret), true);
    assert.equal(verifyHmacRefreshTokenHash(tokenB, hashedA, testSecret), false);

    // Legacy bcrypt format signals caller to fall back to bcrypt.compare
    assert.equal(verifyHmacRefreshTokenHash(tokenA, "$2b$12$legacybcrypthashplaceholder", testSecret), null);
  });

  it("encrypts AI API keys at rest with AES-256-GCM and decrypts legacy plaintext keys", () => {
    const keyMaterial = "unit-test-jwt-secret-for-aes-256-gcm";
    const plainKey = "AIzaSyTestFakeKey1234567890abcdef";
    const encrypted = encryptStoredSecret(plainKey, keyMaterial);

    assert.ok(encrypted.startsWith("enc:v1:"));
    assert.ok(!encrypted.includes(plainKey));
    assert.equal(decryptStoredSecret(encrypted, keyMaterial), plainKey);

    // Idempotent if already encrypted
    assert.equal(encryptStoredSecret(encrypted, keyMaterial), encrypted);

    // Backward compatibility with legacy plaintext
    assert.equal(decryptStoredSecret(plainKey, keyMaterial), plainKey);
  });

  it("refuses hardcoded QR attendance secret fallback in production when JWT_SECRET is missing", () => {
    const prevEnv = process.env.NODE_ENV;
    const prevJwt = process.env.JWT_SECRET;
    process.env.NODE_ENV = "production";
    delete process.env.JWT_SECRET;
    try {
      assert.throws(() => generateAttendanceQrToken(), /Missing JWT_SECRET/);
      assert.throws(() => verifyAttendanceQrToken("SMEQR-1-ABCDEF123456"), /Missing JWT_SECRET/);
    } finally {
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
      if (prevJwt === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevJwt;
    }
  });

  it("configures Docker Compose with dynamic ALLOWED_ORIGINS, COOKIE_SECURE, and MongoDB rs0 replica set", () => {
    const compose = fs.readFileSync(path.join(ROOT, "docker-compose.yml"), "utf8");
    assert.match(compose, /ALLOWED_ORIGINS:\s*\$\{ALLOWED_ORIGINS:-/);
    assert.match(compose, /COOKIE_SECURE:\s*\$\{COOKIE_SECURE:-true\}/);
    assert.match(compose, /replicaSet=rs0/);
    assert.match(compose, /mongo-rs-entrypoint\.sh/);

    const rsScript = path.join(ROOT, "scripts/mongo-rs-entrypoint.sh");
    assert.equal(fs.existsSync(rsScript), true);
    execFileSync("bash", ["-n", rsScript]);
  });

  it("uses bounded express-rate-limit in portal.route.js (no unbounded Map memory leak)", () => {
    const portalRoute = fs.readFileSync(path.join(ROOT, "BackEndSME/src/routes/v1/portal.route.ts"), "utf8");
    assert.match(portalRoute, /import rateLimit from "express-rate-limit"/);
    assert.doesNotMatch(portalRoute, /const rateBuckets = new Map/);
  });

  it("prevents frontend auth redirect loops and refreshes Socket.IO tokens on auth error", () => {
    const clearRoute = path.join(ROOT, "FrontEndSME/src/app/api/auth/clear-session/route.ts");
    assert.equal(fs.existsSync(clearRoute), true);

    const middleware = fs.readFileSync(path.join(ROOT, "FrontEndSME/src/middleware.ts"), "utf8");
    assert.match(middleware, /expired/);
    assert.match(middleware, /cookies\.delete\("refresh_token"\)/);

    const socketHook = fs.readFileSync(path.join(ROOT, "FrontEndSME/src/hooks/useSocket.tsx"), "utf8");
    assert.doesNotMatch(socketHook, /reconnectionAttempts:\s*Infinity/);
    assert.match(socketHook, /\/api\/auth\/refresh/);
  });
});
