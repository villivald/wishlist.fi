import { limitSourceRequest } from "@/features/auth/service/request-limit";
import { consumeRateLimit } from "@/features/auth/service/security";
import { revalidatePath } from "@/i18n/server-navigation";
import {
  browsePath,
  favoritesPath,
  listsPath,
  reservationsPath,
  sharingPath,
} from "@/paths";
export const refreshSharing = (listId: string) => {
  for (const path of [
    listsPath,
    browsePath,
    favoritesPath,
    reservationsPath,
    sharingPath(listId),
  ])
    revalidatePath(path);
  revalidatePath("/lists/[listId]", "layout");
};

export const limitSharing = async (userId: string) => {
  await limitSourceRequest("sharing");
  await consumeRateLimit("sharing", userId, 60, 15 * 60 * 1000);
};
