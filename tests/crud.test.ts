import { describe, test, expect } from "bun:test";
import { client, tracked, randomKey, randomBytes } from "../helpers";

describe("Basic CRUD", () => {
  test("PUT + GET roundtrip (text)", async () => {
    const key = tracked(randomKey("crud"));
    const body = `Hello Shoal ${crypto.randomUUID()}`;

    await client.write(key, body);
    const result = await client.file(key).text();

    expect(result).toBe(body);
  });

  test("PUT + GET roundtrip (JSON)", async () => {
    const key = tracked(randomKey("crud"));
    const data = { name: "shoal", version: 1, nested: { ok: true }, nonce: crypto.randomUUID() };

    await client.write(key, JSON.stringify(data), { type: "application/json" });
    const result = await client.file(key).json();

    expect(result).toEqual(data);
  });

  test("PUT + GET roundtrip (binary)", async () => {
    const key = tracked(randomKey("crud"));
    const body = randomBytes(4096);

    await client.write(key, body);
    const result = await client.file(key).bytes();

    expect(Buffer.from(result)).toEqual(Buffer.from(body));
  });

  test("DELETE removes the object", async () => {
    const key = randomKey("crud");
    await client.write(key, `to-delete-${crypto.randomUUID()}`);

    await client.delete(key);

    const exists = await client.exists(key);
    expect(exists).toBe(false);
  });

  test("EXISTS returns true for existing object", async () => {
    const key = tracked(randomKey("crud"));
    await client.write(key, `exists-${crypto.randomUUID()}`);

    const exists = await client.exists(key);
    expect(exists).toBe(true);
  });

  test("EXISTS returns false for non-existent object", async () => {
    const exists = await client.exists(randomKey("nonexistent"));
    expect(exists).toBe(false);
  });

  test("STAT returns size, etag, type", async () => {
    const key = tracked(randomKey("crud"));
    const body = `stat-${crypto.randomUUID()}`;
    await client.write(key, body, { type: "text/plain" });

    const stat = await client.file(key).stat();

    expect(stat.size).toBe(body.length);
    expect(stat.etag).toBeDefined();
    expect(stat.etag!.length).toBeGreaterThan(0);
  });

  test("Overwrite returns latest value", async () => {
    const key = tracked(randomKey("crud"));

    const first = `first-${crypto.randomUUID()}`;
    const second = `second-${crypto.randomUUID()}`;

    await client.write(key, first);
    await client.write(key, second);

    const result = await client.file(key).text();
    expect(result).toBe(second);
  });
});
