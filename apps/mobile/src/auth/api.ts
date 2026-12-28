import {
  deletionReview,
  deletionRequest,
  appleDeletionStart,
  type DeletionRequest,
} from "@/mobile-api/v1/deletion-contracts";
import {
  cardRequest,
  guestRead,
  guestPage,
  guestSession,
  guestDetail,
  linkChange,
  linkPage,
  createdLink,
  type GuestSession,
  type LinkChange,
  type CardRequest,
} from "@/mobile-api/v1/guest-contracts";
import {
  accessDetails,
  sharingChange,
  incomingPage,
  invitationDetail,
  acceptRequest,
  joinedList,
  type SharingChange,
  type AcceptRequest,
} from "@/mobile-api/v1/sharing-contracts";
import {
  wishAddress,
  wishCommand,
  wishReview,
  transferred,
  type WishCommand,
  type WishAddress,
} from "@/mobile-api/v1/wish-actions";
import {
  postingStatus,
  postingVersion,
} from "@/features/moderation/posting-rules";
import {
  blockChange,
  blockedPage,
  type BlockChange,
} from "@/features/moderation/blocks";
import { reportInput, type ReportInput } from "@/features/moderation/report";
import { wishlistIdSchema } from "@/features/wishlist/service/schemas";
import type { Locale } from "@/i18n/config";
import {
  profileSettings,
  favoriteChange,
  type FavoriteChange,
  listSettings,
  listReview,
  settingsAction,
  type SettingsAction,
  leaveRequest,
  type LeaveRequest,
} from "@/mobile-api/v1/records";
import { MAX_IMAGE_BYTES } from "@/features/media/types";
import { receipt, suggestionRequest } from "@/mobile-api/v1/changes";
import {
  encodeChange,
  withPhoto,
  saved,
  type Change,
  type Photo,
} from "../records/changes";
import { liveWebsite, testWebsite } from "../records/links";
import {
  loadRecords,
  loadArtwork,
  loadImageVariant,
  type ReadTarget,
  type Artwork,
} from "../records/load";
import type { z } from "zod";
import {
  groupInbox,
  groupStart,
  groupAction,
  groupQuery,
  groupDetails,
  groupMatches,
  type GroupStart,
  type GroupAction,
} from "@/mobile-api/v1/group-contracts";
import {
  appleExchangeRequest,
  appleOptions,
  appleStartRequest,
  appleStartResponse,
  errorResponse,
  createdResponse,
  operationKey,
  profileSettingsRequest,
  passwordOptions,
  passwordChangeRequest,
  emailLanguageRequest,
  type ProfileUpdate,
  googleOptions,
  googleStartRequest,
  googleStartResponse,
  sessionResponse,
  signInResponse,
} from "@/mobile-api/v1/contracts";

export type Session = z.infer<typeof sessionResponse>;
export type Failure =
  | z.infer<typeof errorResponse>["error"]["code"]
  | "google_canceled"
  | "apple_canceled"
  | "connection"
  | "storage"
  | "local_only"
  | "sent"
  | "password_changed"
  | "account_deleted"
  | "deletion_uncertain"
  | "password_uncertain"
  | "provider_uncertain"
  | "password-setup"
  | "recovery";
export class RequestError extends Error {
  constructor(
    readonly code: Failure,
    readonly retryAt = 0,
  ) {
    super(code);
  }
}

export function apiOrigin(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.origin !== value ||
    url.username ||
    url.password
  )
    throw new Error("Expected an HTTPS origin without a path");
  return value;
}

export type Action =
  | "sessions"
  | "registration"
  | "verification"
  | "verification/resend"
  | "password"
  | "password-setup"
  | "recovery";

type Method = "GET" | "POST" | "DELETE";

export type OwnerMode = "read" | "create" | "daily";

// Only the authenticated, everyday routes. Account changes, alternate login
// methods and anonymous guest sessions stay outside the owner build.
function allowsDailyRequest(method: Method, path: string, keyed: boolean) {
  if (keyed) {
    if (method === "GET") return path === "operations/current";
    if (method === "DELETE")
      return /^lists\/[\w-]+\/wishes\/[\w-]+\/reservations\/[\w-]+$/.test(path);
    return (
      path === "lists" ||
      /^lists\/[\w-]+\/wishes(?:\/[\w-]+\/reservations(?:\/[\w-]+\/revoke)?)?$/.test(
        path,
      )
    );
  }
  if (path === "session") return method !== "POST";
  if (method === "POST")
    return (
      /^(favorites|library\/leave|media\/suggestion|posting-rules|blocks|reports)$/.test(
        path,
      ) ||
      /^lists\/[\w-]+\/(settings|sharing|sharing-card|guest-links|wishes\/[\w-]+\/manage)$/.test(
        path,
      ) ||
      /^groups(?:\/[\w-]+(?:\/people)?)?$/.test(path) ||
      /^invitations\/[\w-]+$/.test(path)
    );
  if (method !== "GET") return false;
  const route = path.split("?")[0];
  return (
    /^(profile|posting-rules|blocks|library|reservations|collections|people|picks|lists)$/.test(
      route,
    ) ||
    /^(groups|invitations)(\/[\w-]+)?$/.test(route) ||
    /^lists\/[\w-]+(?:\/(?:settings|guest-links|sharing|wishes(?:\/[\w-]+(?:\/manage)?)?))?$/.test(
      route,
    ) ||
    /^media\/[\w-]+$/.test(route)
  );
}

// Independent of the server check. Keyed saves have a separate, narrow allowlist.
function allowsOwnerRequest(
  mode: OwnerMode,
  method: Method,
  path: string,
  token?: string,
  key?: string,
) {
  if (mode === "daily") {
    if (path === "sessions")
      return method === "POST" && token === undefined && key === undefined;
    return (
      !!token &&
      (key === undefined || !!key) &&
      allowsDailyRequest(method, path, key !== undefined)
    );
  }
  if (key !== undefined)
    return (
      mode === "create" &&
      !!token &&
      !!key &&
      ((method === "GET" && path === "operations/current") ||
        (method === "POST" &&
          (path === "lists" || /^lists\/[\w-]+\/wishes$/.test(path))))
    );
  if (method === "POST") return path === "sessions" && token === undefined;
  if (!token) return false;
  if (path === "session") return true;
  if (method !== "GET") return false;
  return (
    /^(lists|reservations)\?page=\d+$/.test(path) ||
    /^lists\/[\w-]+(?:\/wishes(?:\?page=\d+|\/[\w-]+))?$/.test(path) ||
    /^media\/[\w-]+(?:\?w=\d+)?$/.test(path)
  );
}

export function createApi(
  origin: string,
  transport: typeof fetch,
  ownerMode?: OwnerMode,
) {
  const owner = ownerMode ?? (origin === liveWebsite ? "read" : undefined);
  if (owner && origin !== liveWebsite && origin !== testWebsite)
    throw new Error("Unexpected owner API origin");
  const restricted = owner && owner !== "daily";
  const base = `${apiOrigin(origin)}/api/v1`;
  async function send(
    path: string,
    method: Method,
    signal: AbortSignal,
    token?: string,
    body?: unknown,
    key?: string,
  ) {
    if (owner && !allowsOwnerRequest(owner, method, path, token, key))
      throw new RequestError("unavailable");
    const response = await transport(`${base}/${path}`, {
      method,
      signal,
      redirect: "error",
      credentials: "omit",
      headers: {
        Accept: path.endsWith("/sharing-card")
          ? "image/png"
          : path === "guest"
            ? "application/json, image/webp"
            : path === "media/suggestion"
              ? "image/jpeg, image/png, image/webp"
              : path.startsWith("media/")
                ? "image/webp"
                : "application/json",
        ...(!restricted &&
          method === "GET" &&
          (path === "profile" ||
            path.startsWith("people?") ||
            path.startsWith("collections?")) && { "X-Wishlist-Profile": "2" }),
        ...(!restricted &&
          token &&
          path.startsWith("people?") && { "X-Wishlist-Reports": "1" }),
        ...(!restricted &&
          token &&
          method === "GET" &&
          (path.startsWith("library?") ||
            /^lists\/[\w-]+(?:\?|$)/.test(path)) && {
            "X-Wishlist-Membership": "1",
            ...(path.startsWith("library?") && { "X-Wishlist-Previews": "1" }),
          }),
        ...(!restricted &&
          method === "GET" &&
          /^(?:lists(?:\/[\w-]+)?|library|collections|people)(?:\?|$)/.test(
            path,
          ) && { "X-Wishlist-Counts": "1" }),
        ...(!restricted &&
          token &&
          method === "GET" &&
          /^(?:people\?|lists\/[\w-]+(?:\/wishes\/[\w-]+)?(?:\?|$))/.test(
            path,
          ) && { "X-Wishlist-Favorites": "1" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(key ? { "Idempotency-Key": operationKey.parse(key) } : {}),
        ...(body && !(body instanceof FormData)
          ? { "Content-Type": "application/json" }
          : {}),
      },
      body:
        body instanceof FormData
          ? body
          : body
            ? JSON.stringify(body)
            : undefined,
    });
    if (response.redirected) throw new RequestError("connection");
    if (!response.ok) {
      if (response.status === 401 && token)
        throw new RequestError("session_required");
      const { error } = errorResponse.parse(await response.json());
      const seconds = Number(response.headers.get("retry-after"));
      throw new RequestError(
        error.code,
        response.status === 429 && Number.isFinite(seconds)
          ? Date.now() + seconds * 1000
          : 0,
      );
    }
    return response;
  }
  function get(token: string | undefined, signal: AbortSignal) {
    return async (path: string) => {
      const response = await send(path, "GET", signal, token);
      if (response.status !== 200) throw new RequestError("connection");
      return response;
    };
  }
  return {
    async change(
      input: Change,
      key: string,
      token: string,
      signal: AbortSignal,
    ) {
      if (
        restricted &&
        input.kind === "list" &&
        (input.photo ||
          input.input.access !== "PRIVATE" ||
          input.input.reservationsEnabled !== false ||
          (input.input.theme ?? "classic") !== "classic")
      )
        throw new RequestError("unavailable");
      const { path, body } = encodeChange(input);
      const response = await send(
        path,
        input.kind === "cancel" ? "DELETE" : "POST",
        signal,
        token,
        body,
        key,
      );
      if (input.kind === "cancel" || input.kind === "revoke") {
        if (response.status !== 204) throw new RequestError("connection");
        return saved(input, input.reservationId);
      }
      if (response.status !== 201) throw new RequestError("connection");
      return saved(input, createdResponse.parse(await response.json()).id);
    },
    async lookup(key: string, token: string, signal: AbortSignal) {
      const response = await send(
        "operations/current",
        "GET",
        signal,
        token,
        undefined,
        key,
      );
      const result = receipt.parse(await response.json());
      if (restricted && result.kind !== "list" && result.kind !== "wish")
        throw new RequestError("unavailable");
      return result;
    },
    async suggest(
      listId: string,
      url: string,
      token: string,
      signal: AbortSignal,
    ) {
      const response = await send(
        "media/suggestion",
        "POST",
        signal,
        token,
        suggestionRequest.parse({ listId, url }),
      );
      if (response.status === 204) return null;
      if (
        response.status !== 200 ||
        !/^image\/(jpeg|png|webp)$/.test(
          response.headers.get("content-type") ?? "",
        )
      )
        throw new RequestError("connection");
      const image = await response.blob();
      if (!image.size || image.size > MAX_IMAGE_BYTES)
        throw new RequestError("too_large");
      return image;
    },
    async postingRules(accept: boolean, token: string, signal: AbortSignal) {
      const response = await send(
        "posting-rules",
        accept ? "POST" : "GET",
        signal,
        token,
        accept ? { version: postingVersion, accept: true } : undefined,
      );
      if (accept) {
        if (response.status !== 204) throw new RequestError("connection");
        return true;
      }
      return postingStatus.parse(await response.json()).accepted;
    },
    async blocks(
      after: string | undefined,
      token: string,
      signal: AbortSignal,
    ) {
      const response = await send(
        after ? "blocks?after=" + encodeURIComponent(after) : "blocks",
        "GET",
        signal,
        token,
      );
      return blockedPage.parse(await response.json());
    },
    async reviewWish(
      address: WishAddress,
      mode: "manage" | "copy" | "move",
      token: string,
      signal: AbortSignal,
    ) {
      const { listId, wishId } = wishAddress.parse(address);
      const response = await get(
        token,
        signal,
      )(`lists/${listId}/wishes/${wishId}/manage?mode=${mode}`);
      const result = wishReview.parse(await response.json());
      if (
        result.listId !== listId ||
        result.wishId !== wishId ||
        !!result.fields !== (mode === "manage")
      )
        throw new RequestError("connection");
      return result;
    },
    async changeWish(
      address: WishAddress,
      input: WishCommand & { photo?: Photo },
      token: string,
      signal: AbortSignal,
    ) {
      const { listId, wishId } = wishAddress.parse(address);
      const { photo, ...fields } = input;
      const data = wishCommand.parse(fields);
      const response = await send(
        `lists/${listId}/wishes/${wishId}/manage`,
        "POST",
        signal,
        token,
        photo ? withPhoto("wish", data, photo) : data,
      );
      if (data.action === "copy" || data.action === "move") {
        const results = transferred.parse(await response.json());
        if (
          results.length !== data.destinations.length ||
          results.some(
            (item, index) =>
              item.listId !== data.destinations[index][0] ||
              (data.action === "move" && item.wishId !== wishId),
          )
        )
          throw new RequestError("connection");
        return results;
      }
      if (response.status !== 204) throw new RequestError("connection");
    },
    async listSettings(listId: string, token: string, signal: AbortSignal) {
      const response = await get(
        token,
        signal,
      )(`lists/${wishlistIdSchema.parse(listId)}/settings`);
      const settings = listSettings.parse(await response.json());
      if (settings.id !== listId) throw new RequestError("connection");
      return settings;
    },
    async changeSettings(
      listId: string,
      input: SettingsAction & { photo?: Photo },
      token: string,
      signal: AbortSignal,
    ) {
      const { photo, ...fields } = input;
      const data = settingsAction.parse(fields);
      const response = await send(
        `lists/${wishlistIdSchema.parse(listId)}/settings`,
        "POST",
        signal,
        token,
        photo ? withPhoto("settings", data, photo) : data,
      );
      if (data.action === "review" && response.status === 200)
        return listReview.parse(await response.json());
      if (data.action === "review" || response.status !== 204)
        throw new RequestError("connection");
    },
    async leaveList(input: LeaveRequest, token: string, signal: AbortSignal) {
      const response = await send(
        "library/leave",
        "POST",
        signal,
        token,
        leaveRequest.parse(input),
      );
      if (response.status !== 204) throw new RequestError("connection");
    },
    async links(
      listId: string,
      page: number,
      token: string,
      signal: AbortSignal,
    ) {
      const response = await get(
        token,
        signal,
      )(`lists/${wishlistIdSchema.parse(listId)}/guest-links?page=${page}`);
      const result = linkPage.parse(await response.json());
      if (result.id !== listId || result.page !== page)
        throw new RequestError("connection");
      return result;
    },
    async manageLinks(
      listId: string,
      input: LinkChange,
      token: string,
      signal: AbortSignal,
    ) {
      const response = await send(
        `lists/${wishlistIdSchema.parse(listId)}/guest-links`,
        "POST",
        signal,
        token,
        linkChange.parse(input),
      );
      if (input.action === "create" && response.status === 201)
        return createdLink.parse(await response.json());
      if (input.action !== "revoke" || response.status !== 204)
        throw new RequestError("connection");
    },
    async card(
      listId: string,
      input: CardRequest,
      token: string,
      signal: AbortSignal,
    ) {
      const response = await send(
        `lists/${wishlistIdSchema.parse(listId)}/sharing-card`,
        "POST",
        signal,
        token,
        cardRequest.parse(input),
      );
      if (response.headers.get("content-type") !== "image/png")
        throw new RequestError("connection");
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (
        bytes.length < 24 ||
        bytes.length > 4 * 1024 * 1024 ||
        bytes[0] !== 137 ||
        new DataView(bytes.buffer).getUint32(16) !== 1200 ||
        new DataView(bytes.buffer).getUint32(20) !== 800
      )
        throw new RequestError("connection");
      return bytes;
    },
    async openGuest(fragment: string, signal: AbortSignal) {
      const response = await send(
        "guest",
        "POST",
        signal,
        undefined,
        guestRead.parse({ action: "open", token: fragment }),
      );
      return guestSession.parse(await response.json());
    },
    async guestList(
      { credential, listId }: GuestSession,
      page: number,
      signal: AbortSignal,
    ) {
      const response = await send(
        "guest",
        "POST",
        signal,
        undefined,
        guestRead.parse({ action: "list", credential, listId, page }),
      );
      const result = guestPage.parse(await response.json());
      if (result.id !== listId || result.page !== page)
        throw new RequestError("connection");
      return result;
    },
    async guestWish(
      { credential, listId }: GuestSession,
      wishId: string,
      signal: AbortSignal,
    ) {
      const response = await send(
        "guest",
        "POST",
        signal,
        undefined,
        guestRead.parse({ action: "wish", credential, listId, wishId }),
      );
      const result = guestDetail.parse(await response.json());
      if (result.id !== wishId) throw new RequestError("connection");
      return result;
    },
    guestImage(
      { credential, listId }: GuestSession,
      source: Artwork,
      size: number,
      signal: AbortSignal,
    ) {
      return loadImageVariant(
        (imageId, width) => {
          return send(
            "guest",
            "POST",
            signal,
            undefined,
            guestRead.parse({
              action: "image",
              credential,
              listId,
              imageId,
              width,
            }),
          );
        },
        source,
        size,
      );
    },
    async deletionReview(token: string, signal: AbortSignal) {
      const response = await get(token, signal)("account/deletion");
      return deletionReview.parse(await response.json());
    },
    async deletionApple(locale: Locale, token: string, signal: AbortSignal) {
      const response = await send(
        "account/deletion/apple",
        "POST",
        signal,
        token,
        appleDeletionStart.parse({ locale }),
      );
      if (response.status !== 201) throw new RequestError("apple_failed");
      return appleStartResponse.parse(await response.json());
    },
    async deleteAccount(
      input: DeletionRequest,
      token: string,
      signal: AbortSignal,
    ) {
      const response = await send(
        "account/deletion",
        "POST",
        signal,
        token,
        deletionRequest.parse(input),
      );
      if (response.status !== 204) throw new RequestError("connection");
    },
    async groupInbox(page: number, token: string, signal: AbortSignal) {
      const response = await get(token, signal)(`groups?page=${page}`);
      const result = groupInbox.parse(await response.json());
      if (result.page !== page) throw new RequestError("connection");
      return result;
    },
    async group(id: string, token: string, signal: AbortSignal) {
      const response = await get(
        token,
        signal,
      )(`groups/${wishlistIdSchema.parse(id)}`);
      const result = groupDetails.parse(await response.json());
      if (result.id !== id) throw new RequestError("connection");
      return result;
    },
    async groupPeople(
      id: string,
      query: string,
      token: string,
      signal: AbortSignal,
    ) {
      const response = await send(
        `groups/${wishlistIdSchema.parse(id)}/people`,
        "POST",
        signal,
        token,
        groupQuery.parse({ query }),
      );
      return groupMatches.parse(await response.json());
    },
    async startGroup(input: GroupStart, token: string, signal: AbortSignal) {
      const response = await send(
        "groups",
        "POST",
        signal,
        token,
        groupStart.parse(input),
      );
      if (response.status !== 201) throw new RequestError("connection");
      return createdResponse.parse(await response.json()).id;
    },
    async changeGroup(
      id: string,
      input: GroupAction,
      token: string,
      signal: AbortSignal,
    ) {
      const response = await send(
        `groups/${wishlistIdSchema.parse(id)}`,
        "POST",
        signal,
        token,
        groupAction.parse(input),
      );
      if (response.status !== 204) throw new RequestError("connection");
    },
    async sharing(
      listId: string,
      members: number,
      pending: number,
      token: string,
      signal: AbortSignal,
    ) {
      const response = await get(
        token,
        signal,
      )(
        `lists/${wishlistIdSchema.parse(listId)}/sharing?members=${members}&pending=${pending}`,
      );
      const result = accessDetails.parse(await response.json());
      if (
        result.id !== listId ||
        result.membersPage !== members ||
        result.invitationsPage !== pending
      )
        throw new RequestError("connection");
      return result;
    },
    async manageSharing(
      listId: string,
      input: SharingChange,
      token: string,
      signal: AbortSignal,
    ) {
      const response = await send(
        `lists/${wishlistIdSchema.parse(listId)}/sharing`,
        "POST",
        signal,
        token,
        sharingChange.parse(input),
      );
      if (response.status !== 204) throw new RequestError("connection");
    },
    async incoming(page: number, token: string, signal: AbortSignal) {
      const response = await get(token, signal)(`invitations?page=${page}`);
      const result = incomingPage.parse(await response.json());
      if (result.page !== page) throw new RequestError("connection");
      return result;
    },
    async invitation(id: string, token: string, signal: AbortSignal) {
      const response = await get(
        token,
        signal,
      )(`invitations/${wishlistIdSchema.parse(id)}`);
      const result = invitationDetail.parse(await response.json());
      if (result.id !== id) throw new RequestError("connection");
      return result;
    },
    async join(
      id: string,
      review: AcceptRequest,
      token: string,
      signal: AbortSignal,
    ) {
      const response = await send(
        `invitations/${wishlistIdSchema.parse(id)}`,
        "POST",
        signal,
        token,
        acceptRequest.parse(review),
      );
      return joinedList.parse(await response.json());
    },
    async favorite(input: FavoriteChange, token: string, signal: AbortSignal) {
      const response = await send(
        "favorites",
        "POST",
        signal,
        token,
        favoriteChange.parse(input),
      );
      if (response.status !== 204) throw new RequestError("connection");
    },
    async changeBlock(input: BlockChange, token: string, signal: AbortSignal) {
      const response = await send(
        "blocks",
        "POST",
        signal,
        token,
        blockChange.parse(input),
      );
      if (response.status !== 204) throw new RequestError("connection");
    },
    async report(input: ReportInput, token: string, signal: AbortSignal) {
      const response = await send(
        "reports",
        "POST",
        signal,
        token,
        reportInput.parse(input),
      );
      if (response.status !== 204) throw new RequestError("connection");
    },
    async saveEmailLanguage(
      locale: Locale,
      token: string,
      signal: AbortSignal,
    ) {
      const response = await send(
        "preferences",
        "POST",
        signal,
        token,
        emailLanguageRequest.parse({ locale }),
      );
      if (response.status !== 204) throw new RequestError("connection");
    },
    async saveProfile(
      input: ProfileUpdate & { photo?: Photo },
      token: string,
      signal: AbortSignal,
    ) {
      const { photo, ...fields } = input;
      const data = profileSettingsRequest.parse(fields);
      let body: ProfileUpdate | FormData = data;
      if (photo) {
        body = new FormData();
        body.append("profile", JSON.stringify(data));
        body.append("image", photo.file, "avatar");
        body.append("alt", photo.alt.trim());
      }
      const response = await send("profile", "POST", signal, token, body);
      if (response.status !== 204) throw new RequestError("connection");
    },
    async profile(token: string, signal: AbortSignal) {
      const response = await send("profile", "GET", signal, token);
      return profileSettings.parse(await response.json());
    },
    records: (
      target: ReadTarget,
      token: string | undefined,
      signal: AbortSignal,
      locale?: Locale,
    ) =>
      loadRecords(get(token, signal), target, restricted ? undefined : locale),
    artwork: (
      source: Artwork,
      size: number,
      token: string | undefined,
      signal: AbortSignal,
    ) => loadArtwork(get(token, signal), source, size),
    async appleOptions(signal: AbortSignal, token?: string) {
      const response = await get(token, signal)("apple");
      return appleOptions.parse(await response.json()).action;
    },
    async appleStart(
      input: z.infer<typeof appleStartRequest>,
      signal: AbortSignal,
      token?: string,
    ) {
      const response = await send(
        "apple/start",
        "POST",
        signal,
        token,
        appleStartRequest.parse(input),
      );
      if (response.status !== 201) throw new RequestError("apple_failed");
      return appleStartResponse.parse(await response.json());
    },
    async appleExchange(
      input: z.infer<typeof appleExchangeRequest>,
      signal: AbortSignal,
      token?: string,
    ) {
      const response = await send(
        "apple/exchange",
        "POST",
        signal,
        token,
        appleExchangeRequest.parse(input),
      );
      if (response.status !== 201) throw new RequestError("connection");
      return signInResponse.parse(await response.json());
    },
    async googleOptions(signal: AbortSignal, token?: string) {
      const response = await get(token, signal)("google");
      return googleOptions.parse(await response.json());
    },
    async googleStart(
      input: z.infer<typeof googleStartRequest>,
      signal: AbortSignal,
      token?: string,
    ) {
      const response = await send(
        "google/start",
        "POST",
        signal,
        token,
        googleStartRequest.parse(input),
      );
      if (response.status !== 201) throw new RequestError("google_failed");
      return googleStartResponse.parse(await response.json());
    },
    async googleExchange(input: unknown, signal: AbortSignal, token?: string) {
      const response = await send(
        "google/exchange",
        "POST",
        signal,
        token,
        input,
      );
      if (response.status !== 201) throw new RequestError("connection");
      return signInResponse.parse(await response.json());
    },
    async read(token: string, signal: AbortSignal) {
      const response = await send("session", "GET", signal, token);
      if (response.status !== 200) throw new RequestError("connection");
      const current = sessionResponse.parse(await response.json());
      if (owner && !current.user.emailVerified)
        throw new RequestError("session_required");
      return current;
    },
    async passwordAction(token: string, signal: AbortSignal) {
      const response = await get(token, signal)("password");
      return passwordOptions.parse(await response.json()).action;
    },
    async submit(
      path: Action,
      body: unknown,
      signal: AbortSignal,
      token?: string,
    ) {
      const response = await send(
        path,
        "POST",
        signal,
        token,
        path === "password" ? passwordChangeRequest.parse(body) : body,
      );
      if (
        path === "verification/resend" ||
        path === "recovery" ||
        path === "password-setup"
      ) {
        if (response.status !== 204) throw new RequestError("connection");
        return null;
      }
      if (response.status !== 201) throw new RequestError("connection");
      const issued = signInResponse.parse(await response.json());
      if (owner && !issued.user.emailVerified)
        throw new RequestError("session_required");
      return issued;
    },
    async revoke(token: string, signal: AbortSignal) {
      const response = await send("session", "DELETE", signal, token);
      if (response.status !== 204) throw new RequestError("connection");
    },
  };
}
