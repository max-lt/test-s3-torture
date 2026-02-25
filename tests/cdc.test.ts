import { describe, test, expect } from "bun:test";
import { client, tracked, randomKey, randomBytes } from "../helpers";

const NODE_SHARD_DIRS = [
  "/tmp/shoal-node1/shards",
  "/tmp/shoal-node2/shards",
  "/tmp/shoal-node3/shards",
  "/tmp/shoal-node4/shards",
];

/**
 * Count all shard files across every node.
 *
 * Unlike `du -sk`, this is immune to concurrent test writes inflating the
 * measurement — we snapshot a *set* of file paths and compare sets to
 * count only the NEW shards created by a specific write.
 */
async function listAllShards(): Promise<Set<string>> {
  const paths = new Set<string>();
  const glob = new Bun.Glob("**/*");

  for (const dir of NODE_SHARD_DIRS) {
    for await (const path of glob.scan(dir)) {
      // Extract just the filename (shard hash) so identical shards
      // on different nodes are counted once — they're the same content.
      const filename = path.split("/").pop()!;

      if (filename) {
        paths.add(filename);
      }
    }
  }

  return paths;
}

/** Return the number of shard IDs in `after` that were not in `before`. */
function newShardCount(before: Set<string>, after: Set<string>): number {
  let count = 0;

  for (const s of after) {
    if (!before.has(s)) count++;
  }

  return count;
}

describe("CDC (Content-Defined Chunking)", () => {
  test("small edit on large file should not double storage", async () => {
    const key = tracked(randomKey("cdc"));
    const size = 1024 * 1024; // 1 MB

    const original = randomBytes(size);

    // Write original
    await client.write(key, original);

    const shardsAfterWrite = await listAllShards();

    // Insert a 1 KB random string in the middle of the file.
    // CDC boundaries are content-determined, so data before and after the
    // insertion keeps the same boundaries — only the chunk at the insertion
    // point (and possibly its neighbour) changes.
    const insert = randomBytes(1024);
    const offset = Math.floor(size / 2);
    const modified = new Uint8Array(size + insert.length);
    modified.set(original.subarray(0, offset));
    modified.set(insert, offset);
    modified.set(original.subarray(offset), offset + insert.length);

    await client.write(key, modified);

    const shardsAfterEdit = await listAllShards();
    const newShards = newShardCount(shardsAfterWrite, shardsAfterEdit);
    const totalShards = shardsAfterWrite.size;

    console.log(
      `  [cdc] shards after v1: ${totalShards}, new shards after edit: ${newShards}`,
    );

    // Verify data integrity
    const result = await client.file(key).bytes();
    expect(Buffer.from(result)).toEqual(Buffer.from(modified));

    // With CDC, only a small fraction of chunks should change.
    // The file has ~16 chunks (1MB / 64KB avg). A 1KB insertion should
    // affect at most 2-3 chunks → 6-9 new shards (k=2,m=1).
    // We allow up to 50% of total shards as new (generous margin).
    console.log(
      `  [cdc] dedup ratio: ${((1 - newShards / totalShards) * 100).toFixed(1)}%`,
    );
    expect(newShards).toBeLessThan(totalShards * 0.5);
  }, 30_000);

  test("cross-key dedup: similar content under different keys", async () => {
    const key1 = tracked(randomKey("cdc"));
    const key2 = tracked(randomKey("cdc"));
    const size = 1024 * 1024; // 1 MB

    const original = randomBytes(size);
    await client.write(key1, original);

    const shardsAfterFirst = await listAllShards();

    // Write nearly identical content under a different key.
    // Insert 1 KB in the middle — most chunks are identical.
    const insert = randomBytes(1024);
    const offset = Math.floor(size / 2);
    const modified = new Uint8Array(size + insert.length);
    modified.set(original.subarray(0, offset));
    modified.set(insert, offset);
    modified.set(original.subarray(offset), offset + insert.length);

    await client.write(key2, modified);

    const shardsAfterSecond = await listAllShards();
    const newShards = newShardCount(shardsAfterFirst, shardsAfterSecond);
    const totalShards = shardsAfterFirst.size;

    console.log(
      `  [cdc] cross-key: shards after key1: ${totalShards}, new after key2: ${newShards}`,
    );
    console.log(
      `  [cdc] cross-key dedup ratio: ${((1 - newShards / totalShards) * 100).toFixed(1)}%`,
    );

    // Verify both keys return correct data
    const r1 = await client.file(key1).bytes();
    const r2 = await client.file(key2).bytes();
    expect(Buffer.from(r1)).toEqual(Buffer.from(original));
    expect(Buffer.from(r2)).toEqual(Buffer.from(modified));

    // Content-addressed shards: identical chunks produce the same ShardId,
    // so the second write should reuse most shards from the first.
    expect(newShards).toBeLessThan(totalShards * 0.5);
  }, 30_000);

  test("appending to a file reuses existing chunks", async () => {
    const key = tracked(randomKey("cdc"));
    const size = 1024 * 1024; // 1 MB

    const original = randomBytes(size);
    await client.write(key, original);

    const shardsAfterWrite = await listAllShards();

    // Append 10 KB to the end. CDC boundaries in the original data are
    // unchanged — only the last chunk (boundary shift) and the new tail
    // chunk produce new shards.
    const tail = randomBytes(10240);
    const appended = new Uint8Array(size + tail.length);
    appended.set(original);
    appended.set(tail, size);

    await client.write(key, appended);

    const shardsAfterAppend = await listAllShards();
    const newShards = newShardCount(shardsAfterWrite, shardsAfterAppend);
    const totalShards = shardsAfterWrite.size;

    console.log(
      `  [cdc] append: shards after v1: ${totalShards}, new after append: ${newShards}`,
    );

    // Verify
    const result = await client.file(key).bytes();
    expect(result.byteLength).toBe(appended.byteLength);

    // Appending should only create a handful of new shards (last chunk + tail).
    expect(newShards).toBeLessThan(totalShards * 0.5);
  }, 30_000);
});
