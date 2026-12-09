import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seal } from "./privatepay.ts";
import { boxKeyFrom, openPayload } from "./sealed.ts";

// The browser's seal (Web Crypto, the same code the panel runs) must open in the payout worker, with a key made exactly
// as DEPLOY.md step 7 makes it. A mismatch here would leave every private link unpayable.
test("a payload sealed as the browser does opens in the worker, with a key made by the runbook's openssl commands", async () => {
  const dir = mkdtempSync(join(tmpdir(), "nest-box-key-"));
  try {
    const pem = join(dir, "box.pem");
    execFileSync("openssl", ["genpkey", "-algorithm", "RSA", "-pkeyopt", "rsa_keygen_bits:2048", "-out", pem], { stdio: "ignore" });
    const priv = execFileSync("sh", ["-c", `openssl pkey -in ${pem} -outform DER | base64 -w0`]).toString();
    const pub = execFileSync("sh", ["-c", `openssl pkey -in ${pem} -pubout -outform DER | base64 -w0`]).toString();
    const wallet = "0x70997970c51812dc3a010c7d01b50e0d17dc79c8", salt = 0x1f2e3d4c5b6a79880123456789abcdefn;
    const payload = await seal(pub, wallet, salt, true);
    assert.match(payload, /^[A-Za-z0-9+/=]{300,700}$/, "the shape /api/boxes accepts");
    assert.deepEqual(openPayload(boxKeyFrom(priv), payload), { w: wallet, s: salt.toString(), p: 1 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
