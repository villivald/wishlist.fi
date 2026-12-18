import { randomBytes } from "node:crypto";
import { mobileAccess } from "@/mobile-api/v1/access";
import { challengeAction } from "@/mobile-api/v1/contracts";
import { json } from "@/mobile-api/v1/http";

// Only the public site key and the intended action enter this isolated page.
// The app submits the resulting token with the native form, never in a URL.
export function GET(request: Request) {
  if (mobileAccess().mode !== "test")
    return json({ error: { code: "not_found" } }, 404);
  const params = new URL(request.url).searchParams;
  const action = challengeAction.safeParse(params.get("action"));
  const lang = params.get("lang");
  if (!action.success || (lang !== "fi" && lang !== "en") || params.size !== 2)
    return json({ error: { code: "invalid_request" } }, 400);
  const key = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  if (
    (key && !/^[a-zA-Z0-9_-]+$/.test(key)) ||
    Boolean(key) !== Boolean(process.env.TURNSTILE_SECRET_KEY) ||
    (!key && process.env.VERCEL)
  )
    return json({ error: { code: "server_error" } }, 503);
  const nonce = randomBytes(16).toString("base64");
  const widget = key
    ? `<div class="cf-turnstile" data-sitekey="${key}" data-language="${lang}" data-action="${action.data}" data-size="compact" data-callback="complete" data-error-callback="failed" data-expired-callback="failed"></div>
  <script nonce="${nonce}">
    const widget = document.querySelector(".cf-turnstile");
    if (widget.clientWidth >= 300) widget.dataset.size = "flexible";
  </script>
  <script nonce="${nonce}" src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`
    : "";
  return new Response(
    `<!doctype html><html lang="${lang}"><head>
  <meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">
  <style>body{margin:8px}.cf-turnstile{text-align:center}</style>
  <title>${lang === "fi" ? "Turvatarkistus" : "Security check"}</title></head><body>
  <script nonce="${nonce}">
  function complete(token){window.ReactNativeWebView.postMessage(JSON.stringify({token}))}
  function failed(){window.ReactNativeWebView.postMessage("{}")}
  ${key ? "" : "complete('')"}
  </script>${widget}</body></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'`,
        "Referrer-Policy": "no-referrer",
      },
    },
  );
}
