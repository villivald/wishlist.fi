import {
  acceptance,
  postingVersion,
} from "@/features/moderation/posting-rules";
import {
  acceptRules,
  hasAccepted,
} from "@/features/moderation/service/posting";
import {
  ApiError,
  dailyEndpoint,
  deviceSession,
  done,
  json,
  readJsonBody,
} from "@/mobile-api/v1/http";

export const GET = dailyEndpoint(async (request) => {
  const { user } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  return json({
    version: postingVersion,
    accepted: await hasAccepted(user.id),
  });
});
export const POST = dailyEndpoint(async (request) => {
  const { user, session } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  const input = await readJsonBody(request, acceptance, 256);
  if (!(await acceptRules(user.id, session.id, "MOBILE", input)))
    throw new ApiError(401, "session_required");
  return done();
});
