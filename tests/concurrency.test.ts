import { describe, test, expect } from "bun:test";
import { client, tracked, randomKey } from "../helpers";

describe("Concurrency", () => {
  test("50 parallel PUTs (different keys), then 50 GETs", async () => {
    const keys: string[] = [];
    const values: string[] = [];

    for (let i = 0; i < 50; i++) {
      keys.push(tracked(randomKey("conc")));
      values.push(`value-${i}-${crypto.randomUUID()}`);
    }

    await Promise.all(keys.map((key, i) => client.write(key, values[i]!)));

    const results = await Promise.all(
      keys.map((key) => client.file(key).text()),
    );

    for (let i = 0; i < 50; i++) {
      expect(results[i]).toBe(values[i]);
    }
  });

  test("10 parallel PUTs on same key — GET returns one of them", async () => {
    const key = tracked(randomKey("conc"));
    const values = Array.from({ length: 10 }, (_, i) => `race-${i}-${crypto.randomUUID()}`);

    await Promise.all(values.map((v) => client.write(key, v)));

    const result = await client.file(key).text();
    expect(values).toContain(result);
  });

  test("10 parallel GETs on same object", async () => {
    const key = tracked(randomKey("conc"));
    const body = `read-me-${crypto.randomUUID()}`;
    await client.write(key, body);

    const results = await Promise.all(
      Array.from({ length: 10 }, () => client.file(key).text()),
    );

    for (const r of results) {
      expect(r).toBe(body);
    }
  });
});
