import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

// Stand in for the native WebView bridge and Cloudflare's implicit renderer.
// Exercise the same hosted page and isolated Siteverify fixture as the app.
const widget = `
  const host = document.querySelector(".cf-turnstile");
  const config = host.dataset;
  if (config.sitekey !== "isolated-challenge-site") throw new Error("Unexpected site key");
  const frame = document.createElement("div");
  frame.style.cssText = config.size === "compact"
    ? "width:150px;height:140px"
    : "width:100%;min-width:300px;height:65px";
  host.append(frame);
  window[config.callback]("fixture:" + config.action + ":" + crypto.randomUUID());
`;

test("mobile challenge fits the form and binds each response to one action", async ({
  page,
  request,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "ReactNativeWebView", {
      value: {
        postMessage: (data: string) => {
          document.documentElement.dataset.reply = data;
        },
      },
    });
  });
  await page.route(
    "https://challenges.cloudflare.com/turnstile/v0/api.js",
    (route) =>
      route.fulfill({ contentType: "application/javascript", body: widget }),
  );
  const email = `e2e-mobile-${randomUUID()}@example.test`;
  const recover = (challenge: string) =>
    request.post("/api/v1/recovery", { data: { email, challenge } });
  for (const [lang, action, width, size] of [
    ["fi", "sign_up", 276, "compact"],
    ["en", "verification_resend", 315, "compact"],
    ["fi", "password_recovery", 316, "flexible"],
    ["en", "password_recovery", 346, "flexible"],
  ] as const) {
    await page.setViewportSize({ width, height: 158 });
    const response = await page.goto(
      `/api/v1/challenge?action=${action}&lang=${lang}`,
    );
    expect(response?.status()).toBe(200);
    expect(response?.headers()["cache-control"]).toContain("no-store");
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    const container = page.locator(".cf-turnstile");
    await expect(container).toHaveAttribute("data-language", lang);
    await expect(container).toHaveAttribute("data-size", size);
    await expect(page.locator("html")).toHaveAttribute(
      "data-reply",
      /fixture:/,
    );
    const result = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
      token: JSON.parse(document.documentElement.dataset.reply!)
        .token as string,
    }));
    expect(result.width).toBeLessThanOrEqual(width);
    expect(result.height).toBeLessThanOrEqual(158);
    expect(result.token).toContain(`fixture:${action}:`);
    const first = await recover(result.token);
    expect(first.status()).toBe(action === "password_recovery" ? 204 : 403);
    expect((await recover(result.token)).status()).toBe(403);
  }
});
