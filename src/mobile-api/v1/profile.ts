import { ZodError } from "zod";
import { updateProfile } from "@/features/account/service/account";
import { limitSourceRequest } from "@/features/auth/service/request-limit";
import { AuthError, RateLimitError } from "@/features/auth/service/security";
import { stageImage } from "@/features/media/service/media";
import { MediaError } from "@/features/media/types";
import { checkPost } from "@/features/moderation/service/posting";
import { PremiumError } from "@/features/premium/service/entitlements";
import { revalidatePath } from "@/i18n/server-navigation";
import { accountProfilePath, browsePath, favoritesPath } from "@/paths";
import { profileUpdateRequest } from "./contracts";
import {
  ApiError,
  deviceSession,
  done,
  endpoint,
  parseFlatJson,
  readJsonBody,
} from "./http";
import { readImageForm } from "./uploads";

async function profileBody(request: Request, userId: string) {
  const upload = /^multipart\/form-data;/i.test(
    request.headers.get("content-type") ?? "",
  )
    ? await readImageForm(request, "profile")
    : undefined;
  const data = upload
    ? parseFlatJson(upload.fields, profileUpdateRequest)
    : await readJsonBody(request, profileUpdateRequest, 16384);
  const extended = data.photoAction !== undefined;
  if (
    (extended && data.photoAction === "replace") !== !!upload ||
    (upload && !upload.alt)
  )
    throw new ApiError(400, "invalid_request");
  if (upload) checkPost(data);
  const replacement = upload
    ? await stageImage(
        userId,
        { kind: "avatar" },
        upload.alt,
        Buffer.from(await upload.file.arrayBuffer()),
      )
    : extended && data.photoAction === "remove"
      ? null
      : undefined;
  const {
    username,
    name,
    description,
    previousUsername,
    previousName,
    previousDescription,
  } = data;
  return {
    fields: {
      username,
      name,
      description,
      ...(extended && { showPremiumBadge: data.showPremiumBadge }),
    },
    expected: {
      username: previousUsername,
      name: previousName,
      description: previousDescription,
      settings: extended
        ? {
            previousImageId: data.previousImageId,
            previousShowPremiumBadge: data.previousShowPremiumBadge,
            replacement,
          }
        : undefined,
    },
  };
}

export const saveProfile = endpoint(async (request) => {
  const { user, session } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  await limitSourceRequest("profile-change");
  try {
    const { fields, expected } = await profileBody(request, user.id);
    const result = await updateProfile(user.id, session.id, fields, expected);
    if (result === "stale") throw new ApiError(409, "stale_version");
  } catch (error) {
    if (error instanceof RateLimitError) throw error;
    if (error instanceof MediaError) throw new ApiError(400, "invalid_request");
    if (error instanceof PremiumError)
      throw new ApiError(403, "premium_required");
    if (error instanceof AuthError) throw new ApiError(401, "session_required");
    if (error instanceof ZodError && error.issues[0]?.path[0] === "username")
      throw new ApiError(409, "username_taken");
    throw error;
  }
  for (const path of [accountProfilePath, browsePath, favoritesPath])
    revalidatePath(path);
  return done();
});
