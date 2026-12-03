import { describe, expect, it } from "vitest";
import { runSeed } from "../run";
import { MemorySeedWriter } from "../writer";
import { input, validSeed } from "./fixtures";

const opts = (confirmWrite: boolean) => ({ dir: "x", confirmWrite, host: "127.0.0.1" });

function setup(files = [input("a.json", validSeed()), input("b.json", validSeed({ doi: "10.0000/test-only-2" }))], writer = new MemorySeedWriter()) {
  const lines: string[] = [];
  return { writer, lines, deps: { readFiles: () => files, writer, log: (l: string) => void lines.push(l) } };
}

describe("runSeed", () => {
  it("dry run prints host and plan and writes nothing", async () => {
    const { deps, writer, lines } = setup();
    const r = await runSeed(opts(false), deps);
    expect(r.exitCode).toBe(0);
    expect(writer.rows()).toHaveLength(0);
    expect(lines[0]).toContain("127.0.0.1");
    expect(lines.some((l) => l.startsWith("insert 10.0000/test-only-1"))).toBe(true);
  });

  it("confirm-write inserts then updates", async () => {
    const { deps, writer } = setup();
    await runSeed(opts(true), deps);
    expect(writer.rows()).toHaveLength(2);
    const second = await runSeed(opts(true), deps);
    expect(second.printed.some((l) => l.startsWith("update "))).toBe(true);
  });

  it("an invalid file stops before any write and exits 1", async () => {
    const { deps, writer } = setup([input("a.json", validSeed()), input("b.json", { bad: true })]);
    const r = await runSeed(opts(true), deps);
    expect(r.exitCode).toBe(1);
    expect(writer.rows()).toHaveLength(0);
  });

  it("a failed write stops, lists written scales and exits 1", async () => {
    const { deps, lines } = setup(undefined, new MemorySeedWriter("10.0000/test-only-2"));
    const r = await runSeed(opts(true), deps);
    expect(r.exitCode).toBe(1);
    expect(r.written).toEqual(["10.0000/test-only-1"]);
    expect(lines.join("\n")).toContain("10.0000/test-only-2");
  });

  it("a second run only updates", async () => {
    const { deps } = setup();
    await runSeed(opts(true), deps);
    const second = await runSeed(opts(false), deps);
    expect(second.printed.filter((l) => l.startsWith("insert "))).toHaveLength(0);
  });

  it("the host is printed before the first write", async () => {
    const { deps, lines } = setup();
    await runSeed(opts(true), deps);
    const hostIdx = lines.findIndex((l) => l.includes("host: 127.0.0.1"));
    expect(hostIdx).toBe(0);
    expect(lines.findIndex((l) => l.startsWith("writing to host"))).toBeGreaterThan(hostIdx);
  });
});
