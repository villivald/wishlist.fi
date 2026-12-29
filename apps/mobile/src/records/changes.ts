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
  | { kind: "list"; input: z.input<typeof createListRequest>; photo?: Photo }
  | {
      kind: "wish";
      listId: string;
      input: z.input<typeof createWishRequest>;
      photo?: Photo;
    }
  | { kind: "reserve"; listId: string; wishId: string }
  | {
      kind: "cancel" | "revoke";
      listId: string;
      wishId: string;
      reservationId: string;
    };
export type Receipt = z.infer<typeof receipt>;
export const handle = z.strictObject({
  key: operationKey,
  kind: changeKind,
  started: z.int().nonnegative(),
  draftId: z.uuid().optional(),
  userId: id,
  origin: z.string(),
});
export type Handle = z.infer<typeof handle>;
export function canRetry(item: Handle, now = Date.now()) {
  return now >= item.started && now - item.started < retryWindow;
}
export function withPhoto(
  key: "wish" | "list" | "settings",
  fields: unknown,
  photo: Photo,
) {
  const body = new FormData();
  body.append(key, JSON.stringify(fields));
  body.append("image", photo.file, "image");
  body.append("alt", photo.alt);
  return body;
}
export function encodeChange(change: Change): { path: string; body?: unknown } {
  if (change.kind === "list") {
    const input = createListRequest.parse(change.input);
    return {
      path: "lists",
      body: change.photo ? withPhoto("list", input, change.photo) : input,
    };
  }
  const parent = `lists/${id.parse(change.listId)}/wishes`;
  if (change.kind === "wish") {
    createWishRequest.parse(change.input);
    if (!change.photo) return { path: parent, body: change.input };
    return {
      path: parent,
      body: withPhoto("wish", change.input, change.photo),
    };
  }
  const path = `${parent}/${id.parse(change.wishId)}/reservations`;
  if (change.kind === "reserve") return { path, body: {} };
  const booking = `${path}/${id.parse(change.reservationId)}`;
  return change.kind === "revoke"
    ? { path: booking + "/revoke", body: { confirmed: true } }
    : { path: booking };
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
