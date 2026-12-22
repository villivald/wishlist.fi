export type MediaTarget =
  | { kind: "list"; listId: string }
  | { kind: "wish"; listId: string; wishId: string }
  | { kind: "avatar" };

export type MediaImage = {
  id: string;
  alt: string;
  width: number;
  height: number;
  variantWidths: number[];
};

export const imageSelection = {
  select: {
    id: true,
    alt: true,
    width: true,
    height: true,
    variantWidths: true,
  },
} as const;

// Only the prepared file crosses the network. Remote suggestions keep the upload limit.
export const MAX_SOURCE_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

export class MediaError extends Error {}
