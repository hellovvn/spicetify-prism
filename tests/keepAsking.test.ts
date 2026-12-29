import { describe, expect, it } from "vitest";
import { KEEP_ASKING_LIMIT_MS, keepAsking } from "../src/musicbrainz/keepAsking";

const busy = Object.assign(new Error("busy"), { busy: true });
const isBusy = (error: unknown) => (error as any)?.busy === true;

// A pretend clock: waiting (and slow tries) just move it forward.
function fakeClock() {
  const clock = { time: 1_000_000, waits: [] as number[] };
  return {
    clock,
    now: () => clock.time,
    wait: async (ms: number) => {
      clock.waits.push(ms);
      clock.time += ms;
      return true;
    },
  };
}

describe("keepAsking", () => {
  it("asks again while busy, slower each time, and returns the first answer", async () => {
    const { clock, now, wait } = fakeClock();
    let calls = 0;
    const ask = async () => {
      if (++calls < 3) throw busy;
      return ["synthpop"];
    };
    expect(await keepAsking({ ask, isBusy, wait, now })).toEqual({ kind: "answer", value: ["synthpop"] });
    expect(clock.waits).toEqual([30_000, 60_000, 120_000]);
  });

  it.each([0, 30_000, 45_000])("never goes past the limit when each busy try takes %i ms", async (tryMs) => {
    const { clock, now, wait } = fakeClock();
    const started = clock.time;
    let calls = 0;
    // Like the real lookup: busy for tryMs, but it ends early when time is up.
    const ask = async (outOfTime: () => boolean) => {
      calls++;
      for (let spent = 0; spent < tryMs; spent += 500) {
        if (outOfTime()) throw new Error("stopped");
        clock.time += 500;
      }
      throw busy;
    };
    expect(await keepAsking({ ask, isBusy, wait, now })).toEqual({ kind: "failed" });
    expect(clock.time - started).toBeLessThanOrEqual(KEEP_ASKING_LIMIT_MS);
    expect(calls).toBe(3);
  });

  it("tells a running try when the time is up", async () => {
    const { clock, now, wait } = fakeClock();
    const ask = async (outOfTime: () => boolean): Promise<string[]> => {
      expect(outOfTime()).toBe(false);
      clock.time += KEEP_ASKING_LIMIT_MS;
      expect(outOfTime()).toBe(true);
      throw new Error("stopped");
    };
    expect(await keepAsking({ ask, isBusy, wait, now })).toEqual({ kind: "failed" });
  });

  it("fails at once on an error that isn't busy", async () => {
    const { now, wait } = fakeClock();
    let calls = 0;
    const ask = async () => {
      calls++;
      throw new Error("offline");
    };
    expect(await keepAsking({ ask, isBusy, wait, now })).toEqual({ kind: "failed" });
    expect(calls).toBe(1);
  });

  it("stops without asking once the wait says stop", async () => {
    let calls = 0;
    const ask = async () => {
      calls++;
      throw busy;
    };
    expect(await keepAsking({ ask, isBusy, wait: async () => false, now: () => 0 })).toEqual({ kind: "stopped" });
    expect(calls).toBe(0);
  });
});
