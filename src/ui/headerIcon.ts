// Look and hover effect for Prism's star icon in Spotify's header.
//
// Spicetify draws the icon itself (from src/assets/prism.svg), so we can't
// add React code to it. Instead this adds a <style> tag that targets the
// icon's button by its label. The SVG's parts have our own class names:
//   .prism-glow      a soft pastel glow behind the star, hidden until hover
//   .prism-mark      the Prism star (4-point star filled with the pastel
//                    rainbow, same as the page header icon and the app's
//                    .prism-star-icon). Never turns.
//   .prism-flow      a copy of the star whose rainbow slides along (SVG
//                    animateTransform on its gradient), hidden until hover
//   .prism-sparkle   3 little sparkles round the star. Since 2026-12-02 they
//                    are hidden and drawn as HTML (.prism-icon-sparkles, see
//                    SPEED below), same places, same twinkle.
// Hover (mockup "C, colour-matched glow", developer's pick 2026-11-25): the
// flowing copy fades in, so the colours travel through the star, and the glow
// breathes behind it while cycling through the rainbow (hue-rotate).
// The round button has a purple twilight background with a sweeping rainbow
// band. No border ring (the moving neon ring was removed 2026-11-25,
// developer's request).
//
// SPEED (measured over CDP 2026-12-02): any running SVG animation in this
// icon (the sparkles' CSS scale, the flow's SMIL animateTransform) made Chrome
// redo style + layout of the WHOLE window every frame (~525 ms/s of style
// work; side by side lyrics ran at ~25 fps instead of ~60). Pausing SMIL
// (pauseAnimations) didn't help. So:
//   - the sparkles are HTML spans laid over the icon (transform + opacity on
//     HTML run on the graphics card), the SVG ones are hidden;
//   - the SMIL element is taken out of the SVG while the icon isn't hovered
//     or focused (the flowing copy only shows then anyway) and put back on hover.
//
// This runs from the always-on script (src/extensions/prism.tsx), because the
// header icon is visible on every page, not only on the Prism page.

const STYLE_ID = "prism-header-icon";
const BUTTON = 'button[aria-label="Prism"]';
const HOVER = [`${BUTTON}:hover`, `${BUTTON}:focus-visible`];
// Both selectors for one rule, e.g. on(" .prism-glow") ->
// "button[...]:hover .prism-glow, button[...]:focus-visible .prism-glow"
const on = (rest: string) => HOVER.map((h) => h + rest).join(",\n");

const CSS = `
@keyframes prism-icon-glow {
  0%, 100% { opacity: 0.25; transform: scale(0.8); }
  50%      { opacity: 0.85; transform: scale(1.15); }
}
@keyframes prism-icon-hue {
  to { filter: hue-rotate(360deg); }
}

/* overflow: visible lets the sparkles reach past the icon's square box. */
${BUTTON} svg { overflow: visible; }

/* The button's own (grey) background is switched off.
   !important: Spotify sets its own grey (and hover grey) on header buttons.
   isolation: isolate keeps the purple circle behind the button's contents
   but in front of Spotify's header. */
${BUTTON},
${BUTTON}:hover {
  background: transparent !important;
  color: #ffffff !important;
  isolation: isolate;
}

/* The purple circle: the Prism page's twilight look, a purple gradient with
   a soft rainbow band slowly sweeping across. It sits 3 px INSIDE the button,
   so Spotify's header strip, which trims the button's outermost pixels,
   can't flatten the circle's edge. */
@keyframes prism-icon-band {
  0%, 100% { background-position: 0% 50%, 0 0; }
  50%      { background-position: 100% 50%, 0 0; }
}
${BUTTON}::before {
  content: "";
  position: absolute;
  inset: 3px;
  border-radius: 50%;
  /* Two background layers: on top, a rainbow stripe on a layer 3x wider than
     the circle (moving its position slides the stripe across and back);
     underneath, the purple gradient, which stays put. */
  background:
    linear-gradient(110deg, transparent 35%, rgba(255, 150, 200, 0.28) 42%, rgba(255, 240, 150, 0.24) 48%, rgba(150, 240, 190, 0.24) 53%, rgba(140, 200, 255, 0.28) 58%, rgba(190, 160, 255, 0.28) 63%, transparent 70%),
    linear-gradient(135deg, #21143d 0%, #33195a 50%, #4d2270 80%, #6e2f7e 100%);
  background-size: 300% 100%, 100% 100%;
  animation: prism-icon-band 9s ease-in-out infinite;
  pointer-events: none;
}

/* Keep the star above the purple circle and its rainbow band. */
${BUTTON} > span { position: relative; z-index: 1; }

/* The glow grows and shrinks round its OWN centre (transform-box), not the
   picture's corner. Hidden until hover. */
${BUTTON} .prism-glow {
  transform-box: fill-box;
  transform-origin: center;
  opacity: 0;
}
${on(" .prism-glow")} {
  animation: prism-icon-glow 2.4s ease-in-out infinite, prism-icon-hue 2.4s linear infinite;
}
/* The flowing rainbow copy of the star fades in over the still one. */
${BUTTON} .prism-flow {
  opacity: 0;
  transition: opacity 400ms ease-out;
}
${on(" .prism-flow")} { opacity: 1; }

/* Sparkles: each one fades and shrinks away, then pops back. The delays
   stagger them so they twinkle in turn. */
@keyframes prism-icon-twinkle {
  0%, 60%, 100% { opacity: 1; transform: scale(1); }
  75% { opacity: 0.2; transform: scale(0.4); }
  85% { opacity: 1; transform: scale(1.25); }
}
${BUTTON} .prism-sparkle {
  transform-box: fill-box;
  transform-origin: center;
  animation: prism-icon-twinkle 3.2s ease-in-out infinite;
}
${BUTTON} .prism-sparkle:nth-child(2) { animation-delay: -1.2s; }
${BUTTON} .prism-sparkle:nth-child(3) { animation-delay: -2.2s; }

/* The sparkles as HTML (see SPEED): a 24px box over the 24px SVG (1 SVG unit
   = 1px), each sparkle at the SVG one's place and colour. */
${BUTTON}:has(.prism-icon-sparkles) .prism-sparkle { display: none; }
${BUTTON} .prism-icon-sparkles {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
${BUTTON} .prism-icon-sparkles > i {
  position: absolute;
  border-radius: 50%;
  animation: prism-icon-twinkle 3.2s ease-in-out infinite;
}
/* The yellow cross: two 0.9px bars, 2.6px long, round ends, centred at 19.5,4.3. */
${BUTTON} .prism-icon-sparkles > i:nth-child(1) {
  left: 17.75px;
  top: 2.55px;
  width: 3.5px;
  height: 3.5px;
  border-radius: 0;
  background:
    linear-gradient(#ffe2a8, #ffe2a8) center / 0.9px 3.5px no-repeat,
    linear-gradient(#ffe2a8, #ffe2a8) center / 3.5px 0.9px no-repeat;
}
${BUTTON} .prism-icon-sparkles > i:nth-child(2) {
  left: 4.3px;
  top: 17.8px;
  width: 1.4px;
  height: 1.4px;
  background: #a9cdff;
  animation-delay: -1.2s;
}
${BUTTON} .prism-icon-sparkles > i:nth-child(3) {
  left: 18.4px;
  top: 18.4px;
  width: 1.2px;
  height: 1.2px;
  background: #ffb8d9;
  animation-delay: -2.2s;
}

/* People who turn off animations get the same look, standing still. */
@media (prefers-reduced-motion: reduce) {
  ${BUTTON}::before { animation: none; background-position: 50% 50%, 0 0; }
  ${on(" .prism-glow")} { animation: none; opacity: 0.6; }
  ${on(" .prism-flow")} { opacity: 0; }
  ${BUTTON} .prism-sparkle, ${BUTTON} .prism-icon-sparkles > i { animation: none; }
}
`;

// Adds the styles once (safe to call again: it checks first).
export function injectHeaderIconStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

// The header icon's moving parts (see SPEED): HTML sparkles, and the SMIL
// slide only while hovered/focused. Spotify may redraw the header, so the
// icon is re-checked every 2 s (one querySelector) and on every hover.
const SPARKLES_CLASS = "prism-icon-sparkles";
// The SMIL elements taken out, with the gradient each belongs back in.
const parked = new Map<Element, Element>();

function iconSvg(): SVGSVGElement | null {
  return document.querySelector<SVGSVGElement>(`${BUTTON} svg`);
}

function addSparkles(svg: SVGSVGElement): void {
  const box = svg.parentElement;
  if (!box || box.querySelector(`.${SPARKLES_CLASS}`)) return;
  const sparkles = document.createElement("span");
  sparkles.className = SPARKLES_CLASS;
  sparkles.setAttribute("aria-hidden", "true");
  sparkles.innerHTML = "<i></i><i></i><i></i>";
  box.appendChild(sparkles);
}

function parkFlow(svg: SVGSVGElement): void {
  svg.querySelectorAll("animateTransform, animate").forEach((anim) => {
    if (anim.parentElement) parked.set(anim, anim.parentElement);
    anim.remove();
  });
}

function unparkFlow(): void {
  parked.forEach((parent, anim) => {
    if (parent.isConnected) parent.appendChild(anim);
  });
  parked.clear();
}

function hovered(): boolean {
  const button = document.querySelector(BUTTON);
  return !!button && (button.matches(":hover") || button.matches(":focus-visible"));
}

function tidyIcon(): void {
  const svg = iconSvg();
  if (!svg) return;
  addSparkles(svg);
  if (!hovered()) parkFlow(svg);
}

// Run once by the always-on script.
export function startHeaderIconMotion(): void {
  tidyIcon();
  window.setInterval(tidyIcon, 2000);
  const enter = (event: Event) => {
    if (!(event.target as Element | null)?.closest?.(BUTTON)) return;
    unparkFlow();
  };
  const leave = (event: Event) => {
    const from = (event.target as Element | null)?.closest?.(BUTTON);
    const to = ((event as FocusEvent).relatedTarget as Element | null)?.closest?.(BUTTON);
    if (!from || to === from) return;
    const svg = iconSvg();
    if (svg) parkFlow(svg);
  };
  document.addEventListener("pointerover", enter);
  document.addEventListener("focusin", enter);
  document.addEventListener("pointerout", leave);
  document.addEventListener("focusout", leave);
}
