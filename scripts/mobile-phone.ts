import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, request } from "node:https";
import { isIPv4 } from "node:net";
import { pairedCollectionPath } from "../src/mobile-api/v1/collection-query";
import { phoneDirectory, phoneHostname } from "./mobile-test-host";

// Only the local Sessions app should reach the test API over Wi-Fi. Never
// expose Next.js dev, Metro, Mailpit or the database through this listener.
const read = (file: string) => readFileSync(`${phoneDirectory}/${file}`);
const host = read("host").toString();
if (
  !isIPv4(host) ||
  !/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)
)
  throw new Error("Expected the Mac's private IPv4 address");
const authority = phoneHostname ?? host;
const pairing = read("pairing");
if (!/^[a-f0-9]{64}$/.test(pairing.toString()))
  throw new Error("Invalid local pairing configuration");
const ca = readFileSync(".local/mobile/step-6-2/cert.pem");
const routes = new Set([
  "GET /api/v1/apple",
  "POST /api/v1/apple/start",
  "POST /api/v1/apple/exchange",
  "GET /api/v1/google",
  "POST /api/v1/google/start",
  "POST /api/v1/google/exchange",
  "POST /api/v1/sessions",
  "GET /api/v1/session",
  "GET /api/v1/profile",
  "GET /api/v1/account/deletion",
  "POST /api/v1/account/deletion",
  "POST /api/v1/account/deletion/apple",
  "POST /api/v1/profile",
  "POST /api/v1/preferences",
  "POST /api/v1/reports",
  "POST /api/v1/favorites",
  "POST /api/v1/blocks",
  "POST /api/v1/library/leave",
  "DELETE /api/v1/session",
  "POST /api/v1/registration",
  "POST /api/v1/verification",
  "POST /api/v1/verification/resend",
  "POST /api/v1/recovery",
  "GET /api/v1/password",
  "GET /api/v1/posting-rules",
  "POST /api/v1/posting-rules",
  "POST /api/v1/password",
  "POST /api/v1/password-setup",
]);

const server = createServer(
  { cert: read("cert.pem"), key: read("key.pem"), requestTimeout: 15000 },
  (incoming, outgoing) => {
    const { method, url, headers } = incoming;
    const key = Buffer.from(String(headers["x-wishlist-test"] ?? ""));
    const paired =
      key.length === pairing.length && timingSafeEqual(key, pairing);
    const manage =
      /^\/api\/v1\/lists\/[\w-]{1,128}\/wishes\/[\w-]{1,128}\/manage$/;
    const group = /^\/api\/v1\/groups\/[\w-]{1,128}$/;
    const readRecord =
      method === "GET" &&
      (group.test(url ?? "") ||
        /^\/api\/v1\/groups\?page=[1-9]\d{0,4}$/.test(url ?? "") ||
        /^\/api\/v1\/(?:lists|library|reservations|lists\/[\w-]{1,128}\/wishes)(?:\?page=[1-9]\d{0,4})?$/.test(
          url ?? "",
        ) ||
        /^\/api\/v1\/lists\/[\w-]{1,128}(?:\/wishes\/[\w-]{1,128})?(?:\?lang=(?:en|fi)(?:&from=(?:pick|browse))?)?$/.test(
          url ?? "",
        ) ||
        /^\/api\/v1\/lists\/[\w-]{1,128}\/settings$/.test(url ?? "") ||
        /^\/api\/v1\/blocks(?:\?after=[\w-]{1,128})?$/.test(url ?? "") ||
        /^\/api\/v1\/lists\/[\w-]{1,128}\/wishes\?page=[1-9]\d{0,4}&sort=(?:newest|oldest|priority|title)(?:&reserved=1)?(?:&fulfilled=1)?$/.test(
          url ?? "",
        ) ||
        /^\/api\/v1\/lists\/[\w-]{1,128}\/wishes\/[\w-]{1,128}\/manage\?mode=(?:manage|move|copy)$/.test(
          url ?? "",
        ) ||
        /^\/api\/v1\/(?:lists\/[\w-]{1,128}\/sharing\?members=[1-9]\d{0,4}&pending=[1-9]\d{0,4}|invitations(?:\?page=[1-9]\d{0,4}|\/[\w-]{1,128}))$/.test(
          url ?? "",
        ) ||
        /^\/api\/v1\/lists\/[\w-]{1,128}\/guest-links\?page=[1-9]\d{0,4}$/.test(
          url ?? "",
        ) ||
        pairedCollectionPath(url ?? "") ||
        /^\/api\/v1\/picks\?lang=(?:en|fi)$/.test(url ?? "") ||
        /^\/api\/v1\/people\?username=[\w-]{2,40}&page=[1-9]\d{0,3}&lang=(?:en|fi)$/.test(
          url ?? "",
        ) ||
        /^\/api\/v1\/media\/[\w-]{1,128}(?:\?w=(?:64|128|200|256|400|800|1200))?$/.test(
          url ?? "",
        ));
    const writeRecord =
      (method === "GET" && url === "/api/v1/operations/current") ||
      (method === "POST" &&
        (manage.test(url ?? "") ||
          url === "/api/v1/guest" ||
          url === "/api/v1/groups" ||
          group.test(url ?? "") ||
          /^\/api\/v1\/groups\/[\w-]{1,128}\/people$/.test(url ?? "") ||
          /^\/api\/v1\/lists\/[\w-]{1,128}\/(?:guest-links|sharing-card)$/.test(
            url ?? "",
          ) ||
          /^\/api\/v1\/(?:lists\/[\w-]{1,128}\/sharing|invitations\/[\w-]{1,128})$/.test(
            url ?? "",
          ) ||
          url === "/api/v1/media/suggestion" ||
          /^\/api\/v1\/lists\/[\w-]{1,128}\/wishes\/[\w-]{1,128}\/reservations\/[\w-]{1,128}\/revoke$/.test(
            url ?? "",
          ) ||
          /^\/api\/v1\/lists\/[\w-]{1,128}\/settings$/.test(url ?? "") ||
          /^\/api\/v1\/lists(?:\/[\w-]{1,128}\/wishes(?:\/[\w-]{1,128}\/reservations)?)?$/.test(
            url ?? "",
          ))) ||
      (method === "DELETE" &&
        /^\/api\/v1\/lists\/[\w-]{1,128}\/wishes\/[\w-]{1,128}\/reservations\/[\w-]{1,128}$/.test(
          url ?? "",
        ));
    // WKWebView requests only this public page. Its query cannot contain user data.
    const challenge =
      method === "GET" &&
      /^\/api\/v1\/challenge\?action=(sign_up|verification_resend|password_recovery)&lang=(en|fi)$/.test(
        url ?? "",
      );
    if (
      headers.host !== `${authority}:3019` ||
      !(
        challenge ||
        (paired &&
          (readRecord || writeRecord || routes.has(`${method} ${url}`)))
      )
    ) {
      outgoing.writeHead(404).end();
      return;
    }
    outgoing.setHeader("Cache-Control", "private, no-store");
    const upstream = request(
      {
        hostname: "127.0.0.1",
        port: 3018,
        ca,
        method,
        path: url,
        headers: {
          ...(headers["x-wishlist-favorites"] === "1" && {
            "x-wishlist-favorites": "1",
          }),
          ...(headers["x-wishlist-reports"] === "1" && {
            "x-wishlist-reports": "1",
          }),
          ...(headers["x-wishlist-counts"] === "1" && {
            "x-wishlist-counts": "1",
          }),
          ...(headers["x-wishlist-previews"] === "1" && {
            "x-wishlist-previews": "1",
          }),
          ...(headers["x-wishlist-membership"] === "1" && {
            "x-wishlist-membership": "1",
          }),
          ...(headers["x-wishlist-profile"] === "2" && {
            "x-wishlist-profile": "2",
          }),
          ...(method === "POST" && {
            "content-type": headers["content-type"] ?? "",
          }),
          ...(writeRecord &&
            headers["idempotency-key"] && {
              "idempotency-key": headers["idempotency-key"],
            }),
          ...(!challenge &&
            headers.authorization && { authorization: headers.authorization }),
        },
        timeout: 25000,
      },
      (response) => {
        const status = response.statusCode ?? 502;
        console.log(
          method,
          readRecord || writeRecord
            ? "record"
            : challenge
              ? "/api/v1/challenge"
              : url,
          status,
        );
        for (const name of [
          "content-type",
          "content-security-policy",
          "referrer-policy",
          "retry-after",
          "x-wishlist-access",
          "x-wishlist-fulfilled",
        ]) {
          const value = response.headers[name];
          if (value) outgoing.setHeader(name, value);
        }
        outgoing.writeHead(status);
        response.on("error", () => outgoing.destroy());
        response.pipe(outgoing);
      },
    );
    upstream.on("timeout", () => upstream.destroy());
    upstream.on("error", () => {
      if (!outgoing.headersSent) outgoing.writeHead(502);
      outgoing.end();
    });
    outgoing.on("close", () => upstream.destroy());
    incoming.on("error", () => upstream.destroy());
    incoming.pipe(upstream);
  },
);
server.listen(3019, host, () =>
  console.log("Wishlist Sessions is listening on private Wi-Fi."),
);
