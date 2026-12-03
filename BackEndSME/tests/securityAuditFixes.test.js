import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  hashRefreshToken,
  verifyHmacRefreshTokenHash,
  encryptStoredSecret,
  decryptStoredSecret,
} from "../utils/securityHelpers.js";
import {
  generateAttendanceQrToken,
  verifyAttendanceQrToken,
} from "../utils/hrEssEngine.js";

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
});
