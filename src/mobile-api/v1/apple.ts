import { AppleAuthError } from "@/features/auth/service/apple";
import { localAppleProvider } from "@/features/auth/service/apple-grants";
import {
  appleAction,
  claimAppleRequest,
  finishAppleSignIn,
  startAppleRequest,
} from "@/features/auth/service/apple-sessions";
import { limitSourceRequest } from "@/features/auth/service/request-limit";
import { SuspendedAccount } from "@/lib/lucia";
import { issue } from "./auth";
import {
  appleExchangeRequest,
  appleOptions,
  appleStartRequest,
  appleStartResponse,
} from "./contracts";
import {
  ApiError,
  deviceSession,
  endpoint,
  json,
  readJsonBody,
  requireAnonymous,
} from "./http";

async function configured(sessionId: string | null) {
  const provider = await localAppleProvider((state) =>
    claimAppleRequest(state, sessionId),
  );
  if (!provider) throw new ApiError(404, "not_found");
  return provider;
}
async function account(request: Request) {
  if (!request.headers.has("authorization")) return null;
  const current = await deviceSession(request);
  if (!current.user.emailVerified)
    throw new ApiError(403, "verification_required");
  return current;
}
export const options = endpoint(async (request) => {
  await configured(null);
  const current = await account(request);
  const action = current ? await appleAction(current.user.id) : "sign-in";
  return json(appleOptions.parse({ action }));
});
export const start = endpoint(async (request) => {
  await configured(null);
  const input = await readJsonBody(request, appleStartRequest);
  await limitSourceRequest("apple-start", 30);
  if (input.intent === "sign-in") await requireAnonymous(request);
  const current = input.intent === "connect" ? await account(request) : null;
  if (input.intent === "connect" && !current)
    throw new ApiError(401, "session_required");
  try {
    const flow = await startAppleRequest(
      input.locale,
      input.intent === "connect" && current
        ? { sessionId: current.session.id, password: input.password }
        : undefined,
    );
    if (!flow) throw new ApiError(400, "incorrect_password");
    return json(appleStartResponse.parse(flow), 201);
  } catch (error) {
    if (error instanceof AppleAuthError)
      throw new ApiError(409, "apple_failed");
    throw error;
  }
});
export const exchange = endpoint(async (request) => {
  const current = await account(request);
  const provider = await configured(current?.session.id ?? null);
  const proof = await readJsonBody(request, appleExchangeRequest, 24000);
  await limitSourceRequest("apple-exchange", 60);
  try {
    const result = await provider.exchange(proof);
    const token = await finishAppleSignIn(result);
    if (!token) throw new ApiError(409, "apple_link_required");
    return issue(token);
  } catch (error) {
    if (error instanceof AppleAuthError || error instanceof SuspendedAccount)
      throw new ApiError(400, "apple_failed");
    throw error;
  }
});
