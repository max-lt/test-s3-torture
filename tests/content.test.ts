import { describe, test, expect } from "bun:test";
import { client, tracked, randomKey, randomBytes } from "../helpers";

describe("Content edge cases", () => {
  test("empty body (0 bytes)", async () => {
    const key = tracked(randomKey("content"));

    await client.write(key, "");
    const result = await client.file(key).text();

    expect(result).toBe("");
  });

  test("1 byte body", async () => {
    const key = tracked(randomKey("content"));

    const byte = String.fromCharCode(Math.floor(Math.random() * 94) + 33);

    await client.write(key, byte);
    const result = await client.file(key).text();

    expect(result).toBe(byte);
  });

  test.each([
    { label: "8 KB", size: 8 * 1024 },
    { label: "64 KB", size: 64 * 1024 },
    { label: "256 KB", size: 256 * 1024 },
    { label: "1 MB", size: 1024 * 1024 },
    { label: "5 MB", size: 5 * 1024 * 1024 },
    { label: "15 MB", size: 15 * 1024 * 1024 },
  ])("binary roundtrip ($label)", async ({ size }) => {
    const key = tracked(randomKey("content"));
    const body = randomBytes(size);

    await client.write(key, body);
    const result = await client.file(key).bytes();

    expect(result.byteLength).toBe(body.byteLength);
    expect(Buffer.from(result)).toEqual(Buffer.from(body));
  });

  test("explicit content-type is preserved", async () => {
    const key = tracked(randomKey("content"));

    await client.write(key, JSON.stringify({ a: 1, nonce: crypto.randomUUID() }), { type: "application/json" });
    const stat = await client.file(key).stat();

    expect(stat.type).toContain("application/json");
  });
});
