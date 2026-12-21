import {
  checkImages,
  checkLink,
  imageHash,
  PostingError,
} from "@/features/moderation/service/posting";
import { prisma } from "@/lib/prisma";
import { previewImageUrls } from "./product-image-urls";
import { validateRemoteImage } from "./remote-image-validation";
import { publicRemoteUrl, readRemoteResource } from "./remote-resource";
import { prepareImage } from "./validation";

async function checkedPreview(input: Buffer, signal: AbortSignal) {
  const image = await validateRemoteImage(input, signal);
  const prepared = await prepareImage(image.data, false);
  await checkImages(prisma, [
    {
      alt: "",
      uploadHash: imageHash(image.data),
      storedHash: imageHash(prepared.data),
    },
  ]);
  signal.throwIfAborted();
  return image;
}
export const suggestRemoteImage = async (
  input: string,
  signal: AbortSignal,
) => {
  const target = publicRemoteUrl(input);
  checkLink(input);
  const page = await readRemoteResource(target, false, signal);
  if (page.image) return checkedPreview(page.body, signal);
  let failure: unknown;
  for (const url of previewImageUrls(page.body.toString("utf8"), page.url)) {
    try {
      const image = await readRemoteResource(
        url,
        true,
        AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
        page.url,
      );
      return await checkedPreview(image.body, signal);
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof PostingError) throw error;
      failure = error;
    }
  }
  if (failure) throw failure;
  return null;
};
