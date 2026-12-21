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

export function refreshList(id: string) {
  refreshCreatedList(id);
  revalidatePath(reservationsPath);
  revalidatePath(`${listPath(id)}/edit`);
  revalidatePath(`${listPath(id)}/delete`);
  revalidatePath("/lists/[listId]/wishes/[wishId]", "page");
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
