import { describe, test, expect } from "bun:test";
import { makeClient, randomKey, withTimeout } from "../helpers";

describe("Error handling", () => {
  const c = makeClient(4821);

  test("GET non-existent key throws", async () => {
    expect(withTimeout(c.file(randomKey("err")).text())).rejects.toThrow();
  });

  test("DELETE non-existent key does not throw", async () => {
    await withTimeout(c.delete(randomKey("err")));
  });
});
