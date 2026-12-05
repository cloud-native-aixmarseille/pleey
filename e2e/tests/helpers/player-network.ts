import type { Page } from "@playwright/test";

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
