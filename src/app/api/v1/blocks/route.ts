import { blockChange } from "@/features/moderation/blocks";
import { changeBlock, readBlocks } from "@/features/moderation/service/blocks";
import {
  ApiError,
  dailyEndpoint,
  deviceSession,
  done,
  json,
  readJsonBody,
} from "@/mobile-api/v1/http";

export const GET = dailyEndpoint(
  async (request) => {
    const { user, session } = await deviceSession(request);
    if (!user.emailVerified) throw new ApiError(403, "verification_required");
    const after = new URL(request.url).searchParams.get("after") ?? undefined;
    const result = await readBlocks(user.id, session.id, after);
    if (!result) throw new ApiError(400, "invalid_request");
    return json(result);
  },
  ["after"],
);

export const POST = dailyEndpoint(async (request) => {
  const { user, session } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  const result = await changeBlock(
    user.id,
    session.id,
    await readJsonBody(request, blockChange, 1024),
  );
  if (result === "expired") throw new ApiError(401, "session_required");
  if (result === "unavailable") throw new ApiError(404, "not_found");
  if (result === "limited") throw new ApiError(429, "rate_limited");
  if (result === "invalid") throw new ApiError(400, "invalid_request");
  return done();
});
