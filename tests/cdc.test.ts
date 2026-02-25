import { describe, test, expect } from "bun:test";
import { client, tracked, randomKey, randomBytes } from "../helpers";

const NODE_SHARD_DIRS = [
  "/tmp/shoal-node1/shards",
  "/tmp/shoal-node2/shards",
  "/tmp/shoal-node3/shards",
  "/tmp/shoal-node4/shards",
];

async function totalShardSize(): Promise<number> {
  let total = 0;

  for (const dir of NODE_SHARD_DIRS) {
    const proc = Bun.spawn(["du", "-sk", dir], {
      stdout: "pipe",
      stderr: "pipe",
    });

    const out = await new Response(proc.stdout).text();
    await proc.exited;
    const kb = parseInt(out.split("\t")[0]!, 10);

    if (!isNaN(kb)) {
      total += kb;
    }
  }

  return total;
}

describe("CDC (Content-Defined Chunking)", () => {
  test("small edit on large file should not double storage", async () => {
    const key = tracked(randomKey("cdc"));
    const size = 1024 * 1024; // 1 MB

    // Generate a 1MB text-like buffer
    const original = randomBytes(size);

    // Write original
    await client.write(key, original);

    // Wait for replication
    await Bun.sleep(2000);

    const sizeAfterWrite = await totalShardSize();
    console.log(`  [cdc] storage after initial write: ${sizeAfterWrite} KB`);

    // Mutate ~1KB in the middle (0.1% of the file)
    const modified = new Uint8Array(original);
    const offset = Math.floor(size / 2);

    for (let i = 0; i < 1024; i++) {
      modified[offset + i] = modified[offset + i]! ^ 0xff;
    }

    // Overwrite with modified version
    await client.write(key, modified);

    // Wait for replication
    await Bun.sleep(2000);

    const sizeAfterEdit = await totalShardSize();
    const delta = sizeAfterEdit - sizeAfterWrite;
    console.log(`  [cdc] storage after edit: ${sizeAfterEdit} KB`);
    console.log(`  [cdc] delta: ${delta} KB (file size: ${size / 1024} KB)`);

    // Verify the data is correct
    const result = await client.file(key).bytes();
    expect(Buffer.from(result)).toEqual(Buffer.from(modified));

    // CDC should mean the delta is well under the full file size
    // With 4 nodes and erasure coding, full rewrite would be ~2x file size
    // With CDC, only the changed chunks + parity should be stored
    // Allow up to 50% of file size as delta (generous margin)
    expect(delta).toBeLessThan(size / 1024 * 0.5);
    console.log(`  [cdc] dedup ratio: ${((1 - delta / (size / 1024)) * 100).toFixed(1)}%`);
  });

  test("appending to a file reuses existing chunks", async () => {
    const key = tracked(randomKey("cdc"));
    const size = 1024 * 1024; // 1 MB

    const original = randomBytes(size);
    await client.write(key, original);

    await Bun.sleep(2000);

    const sizeAfterWrite = await totalShardSize();

    // Append 10KB to the end
    const appended = new Uint8Array(size + 10240);
    appended.set(original);
    appended.set(randomBytes(10240), size);

    await client.write(key, appended);

    await Bun.sleep(2000);

    const sizeAfterAppend = await totalShardSize();
    const delta = sizeAfterAppend - sizeAfterWrite;
    console.log(`  [cdc] append delta: ${delta} KB (appended: 10 KB to ${size / 1024} KB file)`);

    // Verify
    const result = await client.file(key).bytes();
    expect(result.byteLength).toBe(appended.byteLength);

    // Delta should be much less than the full new file size
    // Only the new chunks + changed boundary chunk should be stored
    expect(delta).toBeLessThan((size + 10240) / 1024 * 0.5);
  });
});
