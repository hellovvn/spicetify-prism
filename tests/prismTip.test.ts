// Prism's tooltips close when their element is taken off the page
// (src/ui/prismTip.ts), with a fake Tippy and a fake clock: no real page needed.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { setPrismTip } from "../src/ui/prismTip";

let tip: any;

beforeEach(() => {
  vi.useFakeTimers();
  const Tippy = (reference: any, props: any) => {
    tip = { reference, props, state: { isVisible: false }, hide: vi.fn(() => (tip.state.isVisible = false)) };
    return tip;
  };
  vi.stubGlobal("window", { Spicetify: { Tippy, TippyProps: {} } });
  vi.stubGlobal("document", { getElementById: () => ({}) }); // the style tag is already there
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function open(element: { isConnected: boolean }) {
  setPrismTip(element as unknown as Element, "pop");
  tip.state.isVisible = true;
  tip.props.onMount(tip); // the event Spicetify's tooltips really send (onShown never fires)
}

describe("an open Prism tooltip", () => {
  test("stays while its element is on the page", () => {
    open({ isConnected: true });
    vi.advanceTimersByTime(2000);
    expect(tip.hide).not.toHaveBeenCalled();
  });

  test("closes when its element is taken off the page, then stops checking", () => {
    const element = { isConnected: true };
    open(element);
    element.isConnected = false;
    vi.advanceTimersByTime(300);
    expect(tip.hide).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("stops checking once it was closed normally", () => {
    open({ isConnected: true });
    tip.state.isVisible = false;
    vi.advanceTimersByTime(300);
    expect(tip.hide).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
