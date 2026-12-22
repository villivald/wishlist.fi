import { revalidatePath } from "@/i18n/server-navigation";
import {
  browsePath,
  favoritesPath,
  listsPath,
  reservationsPath,
} from "@/paths";

export function refreshFavorites() {
  for (const path of [favoritesPath, browsePath, listsPath, reservationsPath])
    revalidatePath(path);
  revalidatePath("/lists/[listId]", "page");
  revalidatePath("/lists/[listId]/wishes/[wishId]", "page");
}
