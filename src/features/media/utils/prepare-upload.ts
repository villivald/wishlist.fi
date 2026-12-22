import { MAX_IMAGE_BYTES, MAX_SOURCE_IMAGE_BYTES, MediaError } from "../types";

const invalid = "Choose a valid, still JPEG, PNG or WebP image.";
const dimensions =
  "Choose a photo up to 64 megapixels and 16,384 pixels per side.";

// Read dimensions before asking the browser to allocate a decoded bitmap.
// The server independently validates the actual bytes of every upload.
function imageSize(data: DataView, type: string) {
  if (
    type === "image/png" &&
    data.getUint32(0) === 0x89504e47 &&
    data.getUint32(4) === 0x0d0a1a0a &&
    data.getUint32(12) === 0x49484452
  ) {
    for (
      let offset = 8;
      offset + 12 <= data.byteLength;
      offset += 12 + data.getUint32(offset)
    ) {
      const chunk = data.getUint32(offset + 4);
      if (chunk === 0x6163544c) break; // acTL marks animated PNG.
      if (chunk === 0x49444154) return [data.getUint32(16), data.getUint32(20)]; // IDAT
    }
  }
  if (
    type === "image/webp" &&
    data.getUint32(0) === 0x52494646 &&
    data.getUint32(8) === 0x57454250
  ) {
    switch (data.getUint32(12)) {
      case 0x56503858: // VP8X
        if (data.getUint8(20) & 2) break; // Animation
        return [
          1 + (data.getUint32(24, true) & 0xffffff),
          1 + (data.getUint32(26, true) >>> 8),
        ];
      case 0x5650384c: {
        // VP8L
        const packed = data.getUint32(21, true);
        return [1 + (packed & 0x3fff), 1 + ((packed >>> 14) & 0x3fff)];
      }
      case 0x56503820: // VP8
        return [
          data.getUint16(26, true) & 0x3fff,
          data.getUint16(28, true) & 0x3fff,
        ];
    }
  }
  if (type === "image/jpeg" && data.getUint16(0) === 0xffd8) {
    let pos = 2;
    while (pos < data.byteLength && data.getUint8(pos) === 0xff) {
      while (data.getUint8(pos) === 0xff) pos++;
      const marker = data.getUint8(pos++);
      if (marker === 0xda || marker === 0xd9) break;
      const length = data.getUint16(pos);
      if (length < 2 || pos + length > data.byteLength) break;
      if ([0xc0, 0xc1, 0xc2].includes(marker)) {
        return [data.getUint16(pos + 5), data.getUint16(pos + 3)];
      }
      pos += length;
    }
  }
  throw new MediaError(invalid);
}

function encode(canvas: HTMLCanvasElement, type: string) {
  return new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, type, 0.88),
  );
}

export async function prepareUpload(file: File): Promise<File> {
  if (file.size > MAX_SOURCE_IMAGE_BYTES)
    throw new MediaError("Choose an image up to 20 MB.");
  if (!file.size) throw new MediaError(invalid);
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new MediaError("Choose a JPEG, PNG, or WebP image.");
  let url: string | undefined;
  const canvas = document.createElement("canvas");
  try {
    const [width, height] = imageSize(
      new DataView(await file.arrayBuffer()),
      file.type,
    );
    if (!width || !height) throw new MediaError(invalid);
    if (width > 16384 || height > 16384 || width * height > 64000000)
      throw new MediaError(dimensions);
    const image = new Image();
    url = URL.createObjectURL(file);
    image.src = url;
    await image.decode();
    // naturalWidth/Height follow EXIF orientation, including portrait photos.
    const { naturalWidth: w, naturalHeight: h } = image;
    if (!w || !h) throw new MediaError(invalid);
    if (
      file.size <= MAX_IMAGE_BYTES &&
      width * height <= 20000000 &&
      Math.max(width, height) <= 8192
    )
      return file;
    const context = canvas.getContext("2d");
    if (!context) throw new MediaError(invalid);
    // Preserve transparency. Browsers without WebP encoding fall back to PNG.
    const type = file.type === "image/jpeg" ? "image/jpeg" : "image/webp";
    let previous = 0;
    for (const limit of [2048, 1600, 1200, 960, 768]) {
      const side = Math.min(limit, Math.max(w, h));
      if (side === previous) continue;
      previous = side;
      canvas.width = Math.max(1, Math.round((w * side) / Math.max(w, h)));
      canvas.height = Math.max(1, Math.round((h * side) / Math.max(w, h)));
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await encode(canvas, type);
      if (blob?.size && blob.size <= MAX_IMAGE_BYTES) {
        const ext =
          blob.type === "image/jpeg"
            ? "jpg"
            : blob.type === "image/webp"
              ? "webp"
              : "png";
        return new File([blob], file.name.replace(/(\.[^.]*)?$/, "." + ext), {
          type: blob.type,
        });
      }
    }
    throw new MediaError("Couldn’t resize this image. Choose a smaller one.");
  } catch (error) {
    if (error instanceof MediaError) throw error;
    throw new MediaError(invalid);
  } finally {
    if (url) URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}
