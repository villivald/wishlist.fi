import { limitAuthRequest } from "@/features/auth/service/request-limit";
import { AuthError } from "@/features/auth/service/security";
import { SharingError } from "@/features/sharing/service/access";
import { removeMember } from "@/features/sharing/service/members";
import { prisma } from "@/lib/prisma";
import {
  ApiError,
  dailyEndpoint,
  deviceSession,
  done,
  readJsonBody,
} from "@/mobile-api/v1/http";
import { leaveRequest } from "@/mobile-api/v1/records";

export const POST = dailyEndpoint(async (request) => {
  const { user, session } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  const input = await readJsonBody(request, leaveRequest, 1024);
  await limitAuthRequest("sharing", user.id, 60);
  // A hidden card has no list ID. Resolve only the caller's own membership,
  // then recheck it and the reviewed permissions under the web service locks.
  const membership = await prisma.membership.findFirst({
    where: { id: input.membershipId, userId: user.id },
    select: { wishlistId: true },
  });
  if (!membership) throw new ApiError(404, "not_found");
  try {
    await removeMember(
      user.id,
      session.id,
      membership.wishlistId,
      input.membershipId,
      input,
    );
  } catch (error) {
    if (error instanceof AuthError) throw new ApiError(401, "session_required");
    if (error instanceof SharingError) throw new ApiError(409, "stale_version");
    throw error;
  }
  return done();
});
