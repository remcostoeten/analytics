// Labels and links that act outside the page leave no trace in it.
const outside = "label,[target=_blank],[download],[href^='mailto:'],[href^='tel:']";

/**
 * @name watchDead
 * @description Calls `report` when a click is followed by no DOM change, resource load,
 * navigation, scroll or focus move within one second. Modified clicks, labels and links that open
 * elsewhere are never watched.
 *
 * @example
 * watchDead(event, button, signal, () => client.track("autocapture", { ...props, kind: "dead" }));
 */
export function watchDead(
  click: MouseEvent,
  element: Element,
  stopped: AbortSignal,
  report: () => void,
) {
  if (click.ctrlKey || click.metaKey || click.shiftKey || element.matches(outside)) return;
  const { href } = location;
  const watch = new AbortController();
  function end() {
    watch.abort();
  }
  const changes = new MutationObserver(end);
  const requests = window.PerformanceObserver && new PerformanceObserver(end);
  const timer = setTimeout(() => {
    if (location.href === href) report();
    end();
  }, 1000);
  watch.signal.addEventListener("abort", () => {
    clearTimeout(timer);
    changes.disconnect();
    requests?.disconnect();
  });
  stopped.addEventListener("abort", end, { signal: watch.signal });
  changes.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  requests?.observe({ type: "resource" });
  for (const type of ["scroll", "focusin", "submit", "invalid", "pagehide", "blur"])
    addEventListener(type, end, { capture: true, signal: watch.signal });
}
