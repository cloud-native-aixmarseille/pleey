import type { Locator, Page } from "@playwright/test";

export async function recordAnswerFeedback(button: Locator) {
  await button.evaluate((element) => {
    element.addEventListener(
      "click",
      () => {
        performance.mark("answer-click");
        const observer = new MutationObserver(() => {
          if (element.getAttribute("aria-busy") !== "true" || !element.textContent?.includes("Sending...")) return;
          observer.disconnect();
          requestAnimationFrame(() => performance.measure("answer-feedback", "answer-click"));
        });
        observer.observe(element, { attributes: true, childList: true, subtree: true });
      },
      { once: true },
    );
  });
}

/** Resource Timing from the built application; no request routing or cache override. */
export async function readPlayerLoad(page: Page) {
  return page.evaluate(() => {
    const resources = (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
      .filter((entry) => new URL(entry.name).pathname.startsWith("/assets/"))
      .map((entry) => ({
        path: new URL(entry.name).pathname,
        transferBytes: entry.transferSize,
        encodedBytes: entry.encodedBodySize,
        durationMs: entry.duration,
      }));
    return {
      readyMs: performance.now(),
      scriptTransferBytes: resources
        .filter((entry) => entry.path.endsWith(".js"))
        .reduce((total, entry) => total + entry.transferBytes, 0),
      resources,
    };
  });
}
