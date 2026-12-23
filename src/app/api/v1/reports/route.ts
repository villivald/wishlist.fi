import { reportInput } from "@/features/moderation/report";
import { submitReport } from "@/features/moderation/service/reports";
import {
  ApiError,
  dailyEndpoint,
  deviceSession,
  done,
  readJsonBody,
} from "@/mobile-api/v1/http";

export const POST = dailyEndpoint(async (request) => {
  const { user, session } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  const input = await readJsonBody(request, reportInput, 4096);
  const result = await submitReport(user.id, session.id, input);
  if (result === "expired") throw new ApiError(401, "session_required");
  if (result === "unavailable") throw new ApiError(404, "not_found");
  if (result === "limited") throw new ApiError(429, "rate_limited");
  if (result === "invalid") throw new ApiError(400, "invalid_request");
  return done();
});
