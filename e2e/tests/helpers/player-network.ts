import { setTimeout as delay } from "node:timers/promises";
import { Protocol } from "@colyseus/sdk";
import type { Locator, Page, WebSocketRoute } from "@playwright/test";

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
      styleTransferBytes: resources
        .filter((entry) => entry.path.endsWith(".css"))
        .reduce((total, entry) => total + entry.transferBytes, 0),
      resources,
    };
  });
}

// Count application bytes only. Never record URLs, tokens or message bodies.
export class PlayerTraffic {
  private startedAt?: number;
  private delayedFrames = 0;
  private readonly samples: {
    sentBytes: number;
    receivedBytes: number;
    sent: number;
    received: number;
    lost: number;
    stateBytes: number[];
    patchBytes: number[];
  }[] = [];

  observe(route: WebSocketRoute, blockIncoming: () => boolean, delayMs: readonly number[] = []) {
    const sample = {
      sentBytes: 0,
      receivedBytes: 0,
      sent: 0,
      received: 0,
      lost: 0,
      stateBytes: [] as number[],
      patchBytes: [] as number[],
    };
    this.startedAt ??= performance.now();
    this.samples.push(sample);
    const server = route.connectToServer();
    route.onMessage((frame) => {
      sample.sent++;
      sample.sentBytes += Buffer.byteLength(frame);
      server.send(frame);
    });
    let delivery = Promise.resolve();
    server.onMessage((frame) => {
      sample.received++;
      sample.receivedBytes += Buffer.byteLength(frame);
      if (blockIncoming()) {
        sample.lost++;
        return;
      }
      if (Buffer.isBuffer(frame)) {
        if (frame[0] === Protocol.ROOM_STATE) sample.stateBytes.push(frame.length);
        if (frame[0] === Protocol.ROOM_STATE_PATCH) sample.patchBytes.push(frame.length);
      }
      // Admission errors can be followed immediately by a close. Start impairment at
      // the first room state and keep subsequent frames in their original order.
      if (!delayMs.length || !sample.stateBytes.length) return route.send(frame);
      const due = performance.now() + delayMs[this.delayedFrames % delayMs.length];
      this.delayedFrames++;
      delivery = delivery.then(async () => {
        const remaining = due - performance.now();
        if (remaining > 0) await delay(remaining);
        route.send(frame);
      });
    });
  }

  report() {
    const elapsedMs = this.startedAt === undefined ? 0 : performance.now() - this.startedAt;
    const frames = this.samples.reduce((count, sample) => count + sample.sent + sample.received, 0);
    return {
      elapsedMs,
      delayedFrames: this.delayedFrames,
      framesPerSecond: elapsedMs ? (frames * 1000) / elapsedMs : 0,
      sockets: this.samples,
    };
  }
}
