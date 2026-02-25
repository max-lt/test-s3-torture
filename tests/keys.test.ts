import { describe, test, expect } from "bun:test";
import { client, tracked, randomKey } from "../helpers";

describe("Key edge cases", () => {
  test("nested slashes: a/b/c/d.txt", async () => {
    const key = tracked(randomKey("keys") + "/a/b/c/d.txt");

    const body = `deep-${crypto.randomUUID()}`;

    await client.write(key, body);
    const result = await client.file(key).text();

    expect(result).toBe(body);
  });

  test("special characters: spaces, +, =, @, !, (, )", async () => {
    const specials = [
      "space file.txt",
      "plus+file.txt",
      "eq=file.txt",
      "at@file.txt",
      "bang!file.txt",
      "paren(1).txt",
    ];

    for (const name of specials) {
      const key = tracked(randomKey("keys") + "/" + name);
      const body = `${name}-${crypto.randomUUID()}`;

      await client.write(key, body);
      const result = await client.file(key).text();

      expect(result).toBe(body);
    }
  });

  test("unicode: emojis, accents, CJK", async () => {
    const names = [
      "émojis-🔥🦀.txt",
      "café-résumé.txt",
      "日本語テスト.txt",
      "中文测试.txt",
    ];

    for (const name of names) {
      const key = tracked(randomKey("keys") + "/" + name);
      const body = `${name}-${crypto.randomUUID()}`;

      await client.write(key, body);
      const result = await client.file(key).text();

      expect(result).toBe(body);
    }
  });

  test("long key (200 chars)", async () => {
    const key = tracked(randomKey("keys") + "/" + "x".repeat(200));
    const body = `long-key-${crypto.randomUUID()}`;

    await client.write(key, body);
    const result = await client.file(key).text();

    expect(result).toBe(body);
  });

  test("dot-prefixed keys: .hidden, ..foo", async () => {
    const names = [".hidden", "..foo", "...bar"];

    for (const name of names) {
      const key = tracked(randomKey("keys") + "/" + name);
      const body = `${name}-${crypto.randomUUID()}`;

      await client.write(key, body);
      const result = await client.file(key).text();

      expect(result).toBe(body);
    }
  });

  test("path traversal-like key: a/../b", async () => {
    const key = tracked(randomKey("keys") + "/a/../b");
    const body = `traversal-${crypto.randomUUID()}`;

    await client.write(key, body);
    const result = await client.file(key).text();

    expect(result).toBe(body);
  });
});
