import { Image, type ImageRef } from "expo-image";
import { useEffect, useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import type { deviceSession } from "../auth/session";
import { Avatar, useControls, styles } from "../prototype/ui";
import { useCardDisplay } from "../tab-transition";
import type { Artwork } from "./load";
import type { CardPhoto } from "./card-photos";

export type Controller = ReturnType<typeof deviceSession>;
export type Reader = Pick<Controller, "records" | "artwork"> & {
  preview?: (source: Artwork, size: number) => CardPhoto | undefined;
};
// Decode the small header portrait once across tab changes. The workspace
// is keyed by account. Drop the image when suspended or entering settings.
export function useAccountAvatar(
  controller: Controller,
  username: string,
  active: boolean,
) {
  const [portrait, setPortrait] = useState<ImageRef>();
  useEffect(() => {
    if (!active) return;
    const task = new AbortController();
    const timeout = setTimeout(() => task.abort(), 15000);
    async function read() {
      const { image } = await controller.profile(task.signal);
      if (!image || task.signal.aborted) return;
      const uri = await controller.artwork(image, 64, task.signal);
      if (task.signal.aborted) return;
      const decoded = await Image.loadAsync(uri);
      if (!task.signal.aborted) setPortrait(decoded);
    }
    void read()
      .catch(() => {
        // The initials remain available if the profile or its image is offline.
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      task.abort();
      clearTimeout(timeout);
      setPortrait(undefined);
    };
  }, [active, controller]);
  return active && portrait ? (
    <Image
      source={portrait}
      accessible={false}
      cachePolicy="none"
      style={{ width: 26, height: 26, borderRadius: 13 }}
    />
  ) : (
    <Avatar size={26} name={username} />
  );
}
export type PictureSize =
  | "report"
  | "pick"
  | "compactPick"
  | "smallPreview"
  | "preview"
  | "thumbnail"
  | "listTile"
  | "avatar"
  | "wishTile"
  | "wish";
const pixels = {
  thumbnail: 200,
  report: 200,
  pick: 200,
  compactPick: 200,
  smallPreview: 200,
  preview: 400,
  avatar: 200,
  listTile: 400,
  wishTile: 400,
  wish: 800,
};
export const pickFrames = {
  pick: { width: 62, height: 62, borderRadius: 9 },
  compactPick: { width: "100%", height: 50, borderRadius: 9 },
} as const;

export function Picture({
  source,
  controller,
  size = "thumbnail",
  avatarSize = 68,
}: {
  source: Artwork;
  controller: Pick<Reader, "artwork" | "preview">;
  size?: PictureSize;
  avatarSize?: number;
}) {
  const { c, t } = useControls();
  const { width, height } = useWindowDimensions();
  const [expanded, expand] = useState(false);
  const ratio = source.width / source.height;
  const photoWidth = Math.min(
    588,
    width - 32,
    height * (expanded ? 0.68 : 0.3) * ratio,
  );
  const frame = {
    thumbnail: styles.thumb,
    ...pickFrames,
    report: { width: 40, height: 40, borderRadius: 8 },
    smallPreview: { width: "100%", height: "100%", borderRadius: 0 },
    preview: { width: "100%", height: "100%", borderRadius: 0 },
    avatar: {
      width: avatarSize,
      height: avatarSize,
      borderRadius: avatarSize / 2,
    },
    listTile: { width: "100%", aspectRatio: 4 / 3 },
    wishTile: { width: "100%", aspectRatio: 1 },
    wish: { width: photoWidth, height: photoWidth / ratio },
  } as const;
  const preview = controller.preview?.(source, pixels[size]);
  const [uri, setUri] = useState(preview?.uri);
  const displayed = useCardDisplay(uri !== null);
  useEffect(() => {
    const task = new AbortController();
    const timeout = setTimeout(() => {
      task.abort();
      setUri(null);
    }, 20000);
    void (
      preview?.response ?? controller.artwork(source, pixels[size], task.signal)
    )
      .then((result) => {
        if (!task.signal.aborted) setUri(result);
      })
      .catch(() => {
        if (!task.signal.aborted) setUri(null);
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      task.abort();
    };
  }, [controller, source, size, preview]);
  const photo = (
    <View
      style={{
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        backgroundColor: c.tray,
        borderRadius: 16,
        ...frame[size],
      }}
    >
      {uri ? (
        <Image
          source={{ uri }}
          onDisplay={displayed}
          style={{ width: "100%", height: "100%" }}
          cachePolicy="none"
          contentFit={size === "wish" ? "contain" : "cover"}
          accessible
          accessibilityLabel={source.alt}
          onError={() => setUri(null)}
        />
      ) : uri === null ? (
        <Text
          style={[
            styles.text,
            styles.note,
            { color: c.muted, textAlign: "center" },
          ]}
          numberOfLines={size === "wish" ? 5 : 3}
        >
          {source.alt || (t.locale === "fi" ? "Ei kuvaa" : "No image")}
        </Text>
      ) : null}
    </View>
  );

  if (size !== "wish" || !uri) return photo;
  const fi = t.locale === "fi";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      accessibilityLabel={source.alt || (fi ? "Toiveen kuva" : "Wish photo")}
      accessibilityHint={
        expanded
          ? fi
            ? "Pienennä kuva"
            : "Shrink photo"
          : fi
            ? "Suurenna kuva"
            : "Enlarge photo"
      }
      onPress={() => expand(!expanded)}
      style={{
        alignSelf: "center",
        minWidth: 44,
        minHeight: 44,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {photo}
    </Pressable>
  );
}
