// Prism's own hover tooltip: Spotify's tooltip (Spicetify.Tippy, same timing
// and placement as Spotify's) in the "night + rainbow line" look that
// chromeTheme.ts gives Spotify's tooltips. Unlike those, this look is ALWAYS
// on (also with No theme), because it belongs to Prism's own elements.
// Use it instead of a native `title`, which Windows draws as a plain grey box.
// Works in both bundles (page + always-on): it adds its own CSS once.

const STYLE_ID = "prism-tip-style";
const NIGHT = "#0b0817";
const RAINBOW = "linear-gradient(90deg, #f6a6c8, #ffd59e, #9fe3d0, #a9d4ff, #b9a7ff)";

const CSS = `
.main-contextMenu-tippy.prism-tip {
  position: relative;
  overflow: hidden;
  background: ${NIGHT} !important;
  color: #e9dcff !important;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 6px !important;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.5) !important;
  padding: 6px 10px;
  font-size: 13px;
  max-width: 280px;
}
.main-contextMenu-tippy.prism-tip::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  background: ${RAINBOW};
  pointer-events: none;
}
`;

function addStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

// One tooltip per element, so setPrismTip can change or remove it later.
const tips = new WeakMap<Element, any>();

// A tooltip closes when the mouse leaves its element. If the element is taken
// off the page while the tooltip is open (you leave the playlist by keyboard
// or link), that never happens and it would stay on screen for good. So while
// a tooltip is open, look now and then whether its element is still there.
const GONE_CHECK_MS = 250;

function closeWhenGone(tip: any): void {
  const timer = setInterval(() => {
    const open = tip.state?.isVisible;
    if (open && tip.reference.isConnected) return;
    clearInterval(timer);
    if (open) tip.hide();
  }, GONE_CHECK_MS);
}

// Gives `element` a Prism tooltip with `text`, changes its text, or (empty
// text) removes it. Safe to call on every update: it only acts on a change.
// Does nothing if Spicetify's Tippy isn't there.
export function setPrismTip(element: Element, text: string | undefined | null): void {
  const existing = tips.get(element);
  if (!text) {
    if (existing) {
      existing.destroy?.();
      tips.delete(element);
    }
    return;
  }
  if (existing) {
    if (existing.props?.content !== text) existing.setContent(text);
    return;
  }
  const Tippy = (window as any).Spicetify?.Tippy;
  const props = (window as any).Spicetify?.TippyProps;
  if (typeof Tippy !== "function" || !props) return;
  addStyle();
  const instance = Tippy(element, {
    ...props,
    content: text,
    allowHTML: false,
    onCreate(tip: any) {
      tip.popper.firstElementChild?.classList.add("prism-tip");
    },
    // onMount, not onShown: Spicetify's tooltips never report "fully shown".
    onMount(tip: any) {
      props.onMount?.(tip);
      closeWhenGone(tip);
    },
  });
  if (instance) tips.set(element, instance);
}
