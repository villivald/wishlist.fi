import { getAuth } from "@/features/auth/actions/get-auth";
import { readImageVariant } from "@/features/media/service/variants";
import { reviewPhoto } from "@/features/moderation/service/review";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ reportId: string }> },
) {
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Robots-Tag": "noindex",
    Vary: "Cookie",
  };
  const unavailable = () => new Response(null, { status: 404, headers });
  const { session } = await getAuth();
  if (!session) return unavailable();
  const { reportId } = await params;
  const media = await reviewPhoto(session.id, reportId);
  if (!media) return unavailable();
  try {
    const body = await readImageVariant(media, 800);
    if (!body || (await reviewPhoto(session.id, reportId))?.id !== media.id) {
      if (body instanceof ReadableStream) await body.cancel();
      return unavailable();
    }
    return new Response(body as BodyInit, {
      headers: { ...headers, "Content-Type": "image/webp" },
    });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
