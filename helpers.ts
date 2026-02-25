import { S3Client } from "bun";
import { afterAll } from "bun:test";

export const PORTS = [4821, 4822, 4823, 4824];
const RUN_ID = crypto.randomUUID().slice(0, 8);

export const ROUND_ROBIN = process.argv.includes("--round-robin");
export const SINGLE_NODE = process.argv.includes("--single-node");

// Provision an API key from the first node's admin endpoint.
// All nodes share keys via gossip, so one create is enough.
const credResponse = await fetch(`http://localhost:${PORTS[0]}/admin/keys`, {
  method: "POST",
});

if (!credResponse.ok) {
  throw new Error(`Failed to create API key: ${credResponse.status} ${await credResponse.text()}`);
}

const creds: { access_key_id: string; secret_access_key: string } =
  await credResponse.json();

const clients = PORTS.map(
  (port) =>
    new S3Client({
      accessKeyId: creds.access_key_id,
      secretAccessKey: creds.secret_access_key,
      endpoint: `http://localhost:${port}`,
      bucket: "mybucket",
    }),
);

// Health tracking per node
const healthy = new Set<number>(PORTS.map((_, i) => i));

async function checkHealth(idx: number): Promise<boolean> {
  try {
    const resp = await fetch(`http://localhost:${PORTS[idx]}/`, {
      method: "HEAD",
      signal: AbortSignal.timeout(500),
    });
    return true;
  } catch {
    return false;
  }
}

async function markUnhealthy(idx: number) {
  healthy.delete(idx);

  // Re-check after 2s in background
  setTimeout(async () => {
    if (await checkHealth(idx)) {
      healthy.add(idx);
    }
  }, 2000);
}

let rrIndex = 0;

function getClientIndex(): number {
  if (!ROUND_ROBIN || SINGLE_NODE) return 0;

  // Try up to clients.length times to find a healthy node
  for (let i = 0; i < clients.length; i++) {
    const idx = rrIndex++ % clients.length;

    if (healthy.has(idx)) return idx;
  }

  // All unhealthy, just round-robin anyway
  return rrIndex++ % clients.length;
}

export function makeClient(port?: number) {
  if (port !== undefined) {
    const idx = PORTS.indexOf(port);

    return idx >= 0
      ? clients[idx]!
      : new S3Client({
          accessKeyId: creds.access_key_id,
          secretAccessKey: creds.secret_access_key,
          endpoint: `http://localhost:${port}`,
          bucket: "mybucket",
        });
  }

  return clients[getClientIndex()]!;
}

// Wrap an async S3 operation with failover
async function withFailover<T>(op: (c: S3Client) => Promise<T>): Promise<T> {
  const tried = new Set<number>();

  while (tried.size < clients.length) {
    const idx = getClientIndex();
    tried.add(idx);

    try {
      const result = await op(clients[idx]!);
      return result;
    } catch (e: any) {
      if (e?.code === "ConnectionRefused" || e?.code === "ConnectionClosed") {
        await markUnhealthy(idx);
        continue;
      }

      throw e;
    }
  }

  throw new Error("all nodes unavailable");
}

const REQUEST_TIMEOUT_MS = 10_000;

export function withTimeout<T>(promise: Promise<T>, ms = REQUEST_TIMEOUT_MS): Promise<T> {
  const signal = AbortSignal.timeout(ms);

  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
    }),
  ]);
}

let keyCounter = 0;
export function randomKey(prefix = "torture") {
  return `${prefix}/${RUN_ID}-${Date.now()}-${keyCounter++}-${Math.random().toString(36).slice(2, 8)}`;
}

export function randomBytes(size: number): Uint8Array {
  const buf = new Uint8Array(size);
  crypto.getRandomValues(buf);
  return buf;
}

const keysToCleanup: string[] = [];

export function tracked(key: string) {
  keysToCleanup.push(key);
  return key;
}

export const client = {
  write: (...args: Parameters<S3Client["write"]>) =>
    withFailover((c) => c.write(...args)),
  file: (name: string) => {
    // file() is sync (lazy ref), we can't failover here.
    // Return a proxy that failovers on actual read operations.
    const idx = getClientIndex();
    return clients[idx]!.file(name);
  },
  delete: (...args: Parameters<S3Client["delete"]>) =>
    withFailover((c) => c.delete(...args)),
  exists: (...args: Parameters<S3Client["exists"]>) =>
    withFailover((c) => c.exists(...args)),
  list: (...args: Parameters<S3Client["list"]>) =>
    withFailover((c) => c.list(...args)),
};

afterAll(async () => {
  const promises = keysToCleanup.map((k) =>
    clients[0]!.delete(k).catch(() => {}),
  );
  await Promise.allSettled(promises);
});
