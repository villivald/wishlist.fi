import { z } from "zod";
import { wishlistIdSchema as id } from "@/features/wishlist/service/schemas";
import {
  changeKind,
  createWishRequest,
  receipt,
  retryWindow,
} from "@/mobile-api/v1/changes";
import { createListRequest, operationKey } from "@/mobile-api/v1/contracts";

export type Photo = { file: Blob; alt: string };
export type Change =
  | { kind: "list"; input: z.input<typeof createListRequest> }
  | {
      kind: "wish";
      listId: string;
      input: z.input<typeof createWishRequest>;
      photo?: Photo;
    }
  | { kind: "reserve"; listId: string; wishId: string }
  | { kind: "cancel"; listId: string; wishId: string; reservationId: string };
export type Receipt = z.infer<typeof receipt>;
export const handle = z.strictObject({
  key: operationKey,
  kind: changeKind,
  started: z.int().nonnegative(),
  userId: id,
  origin: z.string(),
});
export type Handle = z.infer<typeof handle>;
export function canRetry(item: Handle, now = Date.now()) {
  return now >= item.started && now - item.started < retryWindow;
}
export function encodeChange(change: Change): { path: string; body?: unknown } {
  if (change.kind === "list")
    return { path: "lists", body: createListRequest.parse(change.input) };
  const parent = `lists/${id.parse(change.listId)}/wishes`;
  if (change.kind === "wish") {
    createWishRequest.parse(change.input);
    if (!change.photo) return { path: parent, body: change.input };
    const body = new FormData();
    body.append("wish", JSON.stringify(change.input));
    body.append("image", change.photo.file, "image");
    body.append("alt", change.photo.alt);
    return { path: parent, body };
  }
  const path = `${parent}/${id.parse(change.wishId)}/reservations`;
  return change.kind === "reserve"
    ? { path, body: {} }
    : { path: `${path}/${id.parse(change.reservationId)}` };
}
export function saved(change: Change, resultId: string): Receipt {
  return receipt.parse({
    kind: change.kind,
    id: resultId,
    listId: change.kind === "list" ? resultId : change.listId,
    wishId:
      change.kind === "list"
        ? null
        : change.kind === "wish"
          ? resultId
          : change.wishId,
  });
}
