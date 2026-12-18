import { revalidatePath } from "@/i18n/server-navigation";
import {
  browsePath,
  favoritesPath,
  listPath,
  listsPath,
  reservationsPath,
  wishPath,
} from "@/paths";

export function refreshCreatedList(listId: string) {
  for (const path of [listsPath, browsePath, favoritesPath, listPath(listId)])
    revalidatePath(path);
}

export function refreshReservation(listId: string, wishId: string) {
  refreshCreatedList(listId);
  revalidatePath(reservationsPath);
  revalidatePath(wishPath(listId, wishId));
}
export function refreshWish(listId: string, wishId: string) {
  refreshReservation(listId, wishId);
  revalidatePath(`${wishPath(listId, wishId)}/edit`);
  revalidatePath(`${wishPath(listId, wishId)}/delete`);
}
