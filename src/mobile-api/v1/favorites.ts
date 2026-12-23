import { limitSourceRequest } from "@/features/auth/service/request-limit";
import { refreshFavorites } from "@/features/favorites/refresh";
import {
  FavoriteError,
  setFavorite,
} from "@/features/favorites/service/favorites";
import {
  ApiError,
  dailyEndpoint,
  deviceSession,
  done,
  readJsonBody,
} from "./http";
import { favoriteChange } from "./records";

export const changeFavorite = dailyEndpoint(async (request) => {
  const { user } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  const input = await readJsonBody(request, favoriteChange);
  await limitSourceRequest("favorite-change");
  try {
    await setFavorite(
      user.id,
      input,
      input.kind === "person"
        ? { profileRef: input.profileRef }
        : input.kind === "wish"
          ? { listId: input.listId }
          : undefined,
    );
  } catch (error) {
    if (error instanceof FavoriteError) throw new ApiError(404, "not_found");
    throw error;
  }
  refreshFavorites();
  return done();
});
