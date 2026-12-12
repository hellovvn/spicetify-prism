// Ask again for something while MusicBrainz is busy (fix 1, mockup "D",
// developer's pick 2026-12-12): the Grow seed screen carries on without the
// seed's genres and asks again in the background, slower each time. Not
// forever (developer's call): at most KEEP_ASKING_LIMIT_MS in all, then it
// gives up and the next Grow asks again. Pure: the wait and clock are passed in.

// Waits before each try: 30 s, 1 min, then 2 min.
const DELAYS_MS = [30_000, 60_000, 120_000];

// 5.5 minutes for EVERYTHING: the waits and the tries themselves (one try on a
// busy MusicBrainz takes ~30 s, because the lookup has its own retries).
export const KEEP_ASKING_LIMIT_MS = 330_000;

export type KeepAskingResult<T> =
  | { kind: "answer"; value: T }
  | { kind: "failed" } // out of time, or an error that isn't "busy"
  | { kind: "stopped" }; // the wait said stop (the screen closed)

export interface KeepAskingDeps<T> {
  // One try. It should end early (reject) once outOfTime() is true.
  ask: (outOfTime: () => boolean) => Promise<T>;
  // true = still busy: wait and ask again. Any other error ends it as "failed".
  isBusy: (error: unknown) => boolean;
  // Resolves true after `ms`, or false as soon as it should stop.
  wait: (ms: number) => Promise<boolean>;
  now: () => number;
}

export async function keepAsking<T>({ ask, isBusy, wait, now }: KeepAskingDeps<T>): Promise<KeepAskingResult<T>> {
  const deadline = now() + KEEP_ASKING_LIMIT_MS;
  const outOfTime = () => now() >= deadline;
  for (let attempt = 0; ; attempt++) {
    const delay = DELAYS_MS[Math.min(attempt, DELAYS_MS.length - 1)];
    // No time left for another try: say so now instead of waiting for nothing.
    if (now() + delay >= deadline) return { kind: "failed" };
    if (!(await wait(delay))) return { kind: "stopped" };
    try {
      return { kind: "answer", value: await ask(outOfTime) };
    } catch (error) {
      if (!isBusy(error)) return { kind: "failed" };
    }
  }
}
