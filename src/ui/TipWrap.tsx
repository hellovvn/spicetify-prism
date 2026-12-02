// React side of Prism's tooltip (src/ui/prismTip.ts). Wrap ONE element to give
// it hover text in Prism's look instead of a native `title`:
//   <TipWrap text="..."><span className="...">...</span></TipWrap>
// The child must be a DOM element (or a component that passes its ref on) and
// must not have a ref of its own. No text = no tooltip.
// (Not named PrismTip.tsx: Windows would treat it as the same file as prismTip.ts.)

import React from "react";
import { setPrismTip } from "./prismTip";

export function usePrismTip(text: string | undefined | null): (element: Element | null) => void {
  const [element, setElement] = React.useState<Element | null>(null);
  React.useEffect(() => {
    if (element) setPrismTip(element, text);
  }, [element, text]);
  React.useEffect(() => () => {
    if (element) setPrismTip(element, null);
  }, [element]);
  return setElement;
}

export function TipWrap({ text, children }: { text: string | undefined | null; children: React.ReactElement }) {
  const ref = usePrismTip(text);
  return React.cloneElement(children, { ref } as any);
}
