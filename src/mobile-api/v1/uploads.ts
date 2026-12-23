import { limitSourceRequest } from "@/features/auth/service/request-limit";
import { consumeRateLimit } from "@/features/auth/service/security";
import { suggestRemoteImage } from "@/features/media/service/remote-image";
import { RemoteResourceError } from "@/features/media/service/remote-resource";
import { MAX_IMAGE_BYTES } from "@/features/media/types";
import { manageableLists } from "@/features/wishlist/service/access";
import { prisma } from "@/lib/prisma";
import { createWishRequest, suggestionRequest } from "./changes";
import {
  ApiError,
  dailyEndpoint,
  deviceSession,
  done,
  json,
  parseFlatJson,
  readBytes,
  readJsonBody,
} from "./http";

export async function readImageForm(
  request: Request,
  key: "wish" | "profile" | "list" | "settings",
) {
  const type = request.headers.get("content-type") ?? "";
  const bytes = await readBytes(request, MAX_IMAGE_BYTES + 40960);
  const form = await new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": type },
  })
    .formData()
    .catch(() => {
      throw new ApiError(400, "invalid_request");
    });
  const fields = form.get(key),
    file = form.get("image"),
    alt = form.get("alt");
  if (
    [...form].length !== 3 ||
    typeof fields !== "string" ||
    typeof alt !== "string" ||
    alt.trim().length > 300 ||
    !file ||
    typeof file === "string" ||
    file.size === 0
  )
    throw new ApiError(400, "invalid_request");
  if (file.size > MAX_IMAGE_BYTES || Buffer.byteLength(fields) > 32768)
    throw new ApiError(413, "too_large");
  return { fields, file, alt: alt.trim() };
}

export async function readWishBody(request: Request) {
  const type = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data;/i.test(type)) {
    return {
      data: await readJsonBody(request, createWishRequest, 32768),
      photo: null,
    };
  }
  const { fields, file, alt } = await readImageForm(request, "wish");
  const data = parseFlatJson(fields, createWishRequest);
  return {
    data,
    photo: {
      bytes: Buffer.from(await file.arrayBuffer()),
      alt: alt || data.title,
    },
  };
}

export const suggestion = dailyEndpoint(async (request) => {
  const { user } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  await limitSourceRequest("image-suggestion", 100);
  await consumeRateLimit("image-suggestion", user.id, 60, 3600000);
  const { listId, url } = await readJsonBody(request, suggestionRequest, 4096);
  const canManage = () =>
    prisma.wishlist.findFirst({
      where: { id: listId, ...manageableLists(user.id) },
      select: { id: true },
    });
  if (!(await canManage())) throw new ApiError(404, "not_found");
  try {
    const image = await suggestRemoteImage(
      url,
      AbortSignal.any([request.signal, AbortSignal.timeout(18000)]),
    );
    if (!image) return done();
    if (!(await canManage())) throw new ApiError(404, "not_found");
    return new Response(new Uint8Array(image.data), {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": image.contentType,
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof RemoteResourceError && error.retryAfter) {
      const value = error.retryAfter;
      const seconds = /^\d+$/.test(value)
        ? Number(value)
        : Math.ceil((Date.parse(value) - Date.now()) / 1000);
      if (Number.isFinite(seconds) && seconds > 0) {
        const response = json({ error: { code: "rate_limited" } }, 429);
        response.headers.set("Retry-After", String(seconds));
        return response;
      }
    }
    return done();
  }
});
