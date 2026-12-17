import { useEffect, useRef } from "react";

type Options = { escape?: boolean };

/**
 * @name useDismiss
 * @description Closes an open popover when the pointer goes down outside its root element, and on
 * Escape unless `escape` is off for a control that handles Escape in its own key handler. Returns
 * the ref for the root element.
 *
 * @example
 * const root = useDismiss(open, () => setOpen(false));
 * return <div ref={root}>...</div>;
 */
export function useDismiss(open: boolean, close: () => void, { escape = true }: Options = {}) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && root.current?.contains(event.target)) return;
      close();
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    document.addEventListener("pointerdown", closeOutside);
    if (escape) document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open, escape]);

  return root;
}
