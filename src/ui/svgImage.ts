// A still SVG picture as an <img> source ("data:image/svg+xml,...").
//
// Why: Chrome restyles an animated element AND EVERYTHING INSIDE IT on every
// frame (measured over CDP in Spotify, 2026-12-02: a bubble whose SVG had ~17
// shapes cost ~0.3 ms per frame, the same box holding one <img> almost
// nothing). Moving SVG shapes themselves is worse still: the whole Spotify
// window is laid out again every frame. So a moving picture is drawn as ONE
// <img> of a still SVG, and the <img> (or a box with only that inside) moves.
// Ids inside the picture (gradients) are private to it.

export function svgImage(viewBox: string, inner: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${inner}</svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

// Numbers for SVG markup: at most 3 decimals, no "-0".
export const num = (value: number): string => {
  const rounded = Math.round(value * 1000) / 1000;
  return String(rounded === 0 ? 0 : rounded);
};
