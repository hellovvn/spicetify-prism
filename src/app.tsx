// Prism: the PAGE (a Spicetify "custom app", since step 12a).
//
// Spicetify shows this when you open /prism, e.g. by clicking the
// Prism icon in Spotify's header (Spicetify adds that icon for custom apps;
// its picture is src/assets/prism.svg, set in src/settings.json).
// The always-on part (right-click menu etc.) is in src/extensions/prism.tsx.
//
// KEPT ALIVE (2026-12-01): Spicetify removes this component whenever you open
// another Spotify page, which used to throw away a half-done Grow, Remix or
// Merge (and stop its scan). So the real page (PrismPage) is drawn ONCE into
// its own box with its own React root, kept in a module variable (this
// bundle stays loaded while Spotify runs). App only lends that box a spot:
// it's put back in when /prism opens and taken out (not destroyed) when you
// leave, so scans keep running and every screen keeps its state. PrismPage
// itself decides which screens are worth keeping (see KEPT_VIEWS there).

import React from "react";
import { PrismPage } from "./ui/PrismPage";
import { startErrorLog } from "./report/errorLog";

// Remember Prism's last few warnings, so a bug report can include them (memory only).
startErrorLog();

// The page's own box, made the first time /prism opens.
let keptBox: HTMLDivElement | null = null;

// One-time "appear" animations (fade, rise). The browser replays an element's
// animations every time it's put back on the page, so coming back to /prism
// faded the pop-up dim (and the page) in again from nothing for a moment.
// Once such an animation has finished, its element is marked and styles.ts
// switches its animation off ([data-prism-shown]), so a return shows it at once.
const APPEAR_ANIMATIONS = new Set(["prism-fade", "prism-rise"]);

function pageBox(): HTMLDivElement {
  if (!keptBox) {
    keptBox = document.createElement("div");
    // display: contents = the box draws nothing itself, so the page lays out
    // exactly as if it sat straight in Spicetify's container (min-height 100%).
    keptBox.style.display = "contents";
    keptBox.addEventListener("animationend", (event) => {
      if (APPEAR_ANIMATIONS.has(event.animationName)) (event.target as HTMLElement).setAttribute("data-prism-shown", "");
    });
    (Spicetify.ReactDOM as any).createRoot(keptBox).render(<PrismPage />);
  }
  return keptBox;
}

export default function App() {
  const spot = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const box = pageBox();
    spot.current?.appendChild(box);
    // A stats page that "minimized" into the side panel hid its content
    // while leaving (styles.ts, .is-leaving): show it again.
    box.querySelector(".prism-cosmos")?.classList.remove("is-leaving");
    return () => box.remove(); // taken out, still alive
  }, []);
  return <div ref={spot} style={{ display: "contents" }} />;
}
