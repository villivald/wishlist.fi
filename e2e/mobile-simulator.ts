import { execFile, execFileSync } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as httpsServer, request } from "node:https";
import { promisify } from "node:util";

// This optional local relay sits between the simulator and the unchanged
// development API. Discard the successful reply, then block receipt checks
// until XCTest has seen the disconnected state. Never log request data.
// Settings recover by rereading the saved version without a second POST.
async function interruptedWrite(
  mode: "cross-device" | "list-settings" | "wish-management",
) {
  const settings = mode !== "cross-device";
  const path = mode === "wish-management" ? "/manage" : "/settings";
  const cert = readFileSync(".local/mobile/step-6-2/cert.pem");
  const key = readFileSync(".local/mobile/step-6-2/key.pem");
  let disconnected = false;
  let blocked = false;
  let submissions = 0;
  let recovered = false;
  const server = httpsServer({ cert, key }, (req, res) => {
    const { method, url, headers } = req;
    if (headers.host !== "127.0.0.1:3020" || !url?.startsWith("/api/v1/")) {
      res.writeHead(404).end();
      return;
    }
    const lookup =
      method === "GET" &&
      (settings
        ? url.split("?")[0].endsWith(path)
        : url === "/api/v1/operations/current");
    if (!settings && lookup && disconnected) {
      blocked = true;
      res.destroy();
      return;
    }
    const submit =
      method === "POST" &&
      (settings
        ? !recovered && url.split("?")[0].endsWith(path)
        : url.endsWith("/reservations"));
    if (submit) submissions++;
    const upstream = request(
      {
        hostname: "127.0.0.1",
        port: 3018,
        ca: cert,
        method,
        path: url,
        headers: { ...headers, host: "127.0.0.1:3018" },
      },
      (reply) => {
        if (submit && reply.statusCode === (settings ? 204 : 201)) {
          disconnected = true;
          reply.resume();
          res.destroy();
          return;
        }
        if (
          lookup &&
          (settings ? disconnected : blocked) &&
          reply.statusCode === 200
        )
          recovered = true;
        res.writeHead(reply.statusCode ?? 502, reply.headers);
        reply.pipe(res);
      },
    );
    upstream.on("error", () => res.destroy());
    req.pipe(upstream);
  });
  server.listen(3020, "127.0.0.1");
  await once(server, "listening");
  return {
    reconnect() {
      if (!disconnected || !blocked)
        throw new Error("Missing interrupted lookup");
      disconnected = false;
    },
    verify() {
      if (!recovered || submissions !== 1)
        throw new Error(
          "Expected one submission and a successful recovery read",
        );
    },
    close: () => server.close(),
  };
}

// Only the XCTest runner visits these one-use checkpoints. Each response
// releases the next UI action after Chromium has verified its side.
export async function simulatorCheck(
  run: string,
  steps: Record<string, () => Promise<void>>,
  mode:
    | "cross-device"
    | "discovery"
    | "preferences"
    | "account"
    | "identities"
    | "password"
    | "password-setup"
    | "profile"
    | "avatar"
    | "categories"
    | "reports"
    | "blocks"
    | "posting"
    | "leave"
    | "list-settings"
    | "list-management"
    | "wish-management"
    | "deletion"
    | "groups"
    | "guests"
    | "sharing"
    | "favorites"
    | "category-switches"
    | "search"
    | "verification"
    | "links"
    | "owner-create"
    | "owner-daily" = "cross-device",
) {
  const queue = Object.entries(steps);
  const device = readFileSync(".local/mobile/step-6-2/device", "utf8").trim();
  const gemHome = `${execFileSync("brew", ["--prefix", "cocoapods"], {
    encoding: "utf8",
  }).trim()}/libexec`;
  let failure: unknown;
  const relay =
    (mode === "cross-device" ||
      mode === "list-settings" ||
      mode === "wish-management") &&
    process.env.WISHLIST_SIMULATOR_CHECK === "interrupt"
      ? await interruptedWrite(mode)
      : undefined;
  if (relay && mode === "cross-device")
    queue.splice(2, 0, ["reconnect", async () => relay.reconnect()]);
  const server = createServer(async (req, res) => {
    const next = queue[0];
    if (!next || req.method !== "GET" || req.url !== `/${run}/${next[0]}`) {
      res.writeHead(404).end();
      return;
    }
    queue.shift();
    try {
      await next[1]();
      res.writeHead(204, { "Cache-Control": "no-store" }).end();
    } catch (error) {
      failure = error;
      res.writeHead(500).end();
    }
  });
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing local runner port");
    const options = {
      env: {
        ...process.env,
        GEM_HOME: gemHome,
        WISHLIST_CHECK_URL: `http://127.0.0.1:${address.port}/${run}`,
      },
      timeout:
        mode === "categories" ||
        mode === "list-management" ||
        mode === "deletion" ||
        mode === "groups" ||
        mode === "guests" ||
        mode === "sharing" ||
        mode === "favorites" ||
        mode === "wish-management"
          ? 540000
          : mode === "owner-daily"
            ? 300000
            : 200000,
      maxBuffer: 16000000,
    };
    await promisify(execFile)(
      "ruby",
      ["apps/mobile/checks/review.rb", device, mode],
      options,
    ).catch((error) => {
      if (failure) throw failure;
      const details = String(error.stdout)
        .split("\n")
        .filter((line) =>
          /error:|Audit issue|Test Case|Waiting .* to exist/.test(line),
        )
        .slice(-8)
        .join("\n");
      throw new Error(`Simulator check failed. ${details}`);
    });
    if (failure) throw failure;
    if (queue.length)
      throw new Error(`Missing simulator checkpoint ${queue[0][0]}`);
    relay?.verify();
  } finally {
    server.close();
    relay?.close();
  }
}
