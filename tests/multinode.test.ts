import { describe, test, expect } from "bun:test";
import { S3Client } from "bun";
import { PORTS, makeClient, tracked, randomKey } from "../helpers";

describe("Multi-node consistency", () => {
  const clients = PORTS.map((p) => ({ port: p, client: makeClient(p) }));

  const MAX_WAIT_MS = 30_000;
  const POLL_INTERVAL_MS = 100;

  async function getWithRetry(
    c: S3Client,
    key: string,
    label: string,
  ): Promise<string> {
    const t0 = performance.now();

    while (true) {
      try {
        const result = await c.file(key).text();
        const elapsed = performance.now() - t0;
        console.log(`  [sync] ${label}: OK after ${elapsed.toFixed(0)}ms`);
        return result;
      } catch (e) {
        const elapsed = performance.now() - t0;

        if (elapsed >= MAX_WAIT_MS) {
          console.log(
            `  [sync] ${label}: FAILED after ${elapsed.toFixed(0)}ms`,
          );
          throw e;
        }

        await Bun.sleep(POLL_INTERVAL_MS);
      }
    }
  }

  test("PUT on node 4821, GET from all other nodes", async () => {
    const key = tracked(randomKey("multi"));
    const body = `distributed-${crypto.randomUUID()}`;

    await clients[0]!.client.write(key, body);

    for (const { port, client: c } of clients.slice(1)) {
      const result = await getWithRetry(c, key, `4821 → ${port}`);
      expect(result).toBe(body);
    }
  });

  test("PUT on each node, GET from another", async () => {
    for (let i = 0; i < clients.length; i++) {
      const key = tracked(randomKey("multi"));
      const body = `from-node-${clients[i]!.port}-${crypto.randomUUID()}`;
      const writerPort = clients[i]!.port;
      const readerIdx = (i + 1) % clients.length;
      const readerPort = clients[readerIdx]!.port;

      await clients[i]!.client.write(key, body);

      const result = await getWithRetry(
        clients[readerIdx]!.client,
        key,
        `${writerPort} → ${readerPort}`,
      );
      expect(result).toBe(body);
    }
  });
});
