import { describe, expect, it } from "vitest";
import { runLimited } from "../limit";

describe("runLimited", () => {
  it("returns results in task order whatever the settle order", async () => {
    const delays = [30, 5, 15, 1];
    const tasks = delays.map((d, i) => () => new Promise<number>((r) => setTimeout(() => r(i), d)));
    expect(await runLimited(tasks, 2)).toEqual([0, 1, 2, 3]);
  });

  it("returns an empty array for no tasks", async () => {
    expect(await runLimited([], 3)).toEqual([]);
  });

  it("rejects with the first error, starts no new task, and waits for in-flight tasks", async () => {
    const started: number[] = [];
    let slowDone = false;
    const tasks = [
      async () => {
        started.push(0);
        await new Promise((r) => setTimeout(r, 20));
        slowDone = true;
        return 0;
      },
      async () => {
        started.push(1);
        throw new Error("boom");
      },
      async () => {
        started.push(2);
        return 2;
      },
      async () => {
        started.push(3);
        return 3;
      },
    ];
    await expect(runLimited(tasks, 2)).rejects.toThrow("boom");
    expect(slowDone).toBe(true);
    expect(started).toEqual([0, 1]);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("throws for max %s", async (max) => {
    await expect(runLimited([async () => 1], max)).rejects.toThrow(/max/);
  });
});
