import { describe, test, expect } from "bun:test";
import { client, tracked, randomKey } from "../helpers";

describe("List objects", () => {
  test("list objects with prefix", async () => {
    const prefix = randomKey("list") + "/";

    for (let i = 0; i < 5; i++) {
      const key = tracked(prefix + `item-${i}`);
      await client.write(key, `value-${i}-${crypto.randomUUID()}`);
    }

    const result = await client.list({ prefix });

    expect(result.contents?.length).toBe(5);
  });

  test("list with maxKeys pagination", async () => {
    const prefix = randomKey("list") + "/";

    for (let i = 0; i < 5; i++) {
      const key = tracked(prefix + `page-${i}`);
      await client.write(key, `v-${i}-${crypto.randomUUID()}`);
    }

    const page1 = await client.list({ prefix, maxKeys: 2 });

    expect(page1.contents?.length).toBe(2);
    expect(page1.isTruncated).toBe(true);
  });

  test("list with non-existent prefix returns empty", async () => {
    const result = await client.list({ prefix: "nonexistent-prefix-999/" });

    expect(result.contents?.length ?? 0).toBe(0);
  });
});
