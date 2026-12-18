import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { ActivityIndicator, Text, View, useColorScheme } from "react-native";
import type { deviceSession } from "../auth/session";
import { palettes, styles } from "../prototype/ui";
import type { Artwork } from "./load";

export type Controller = ReturnType<typeof deviceSession>;
export type Reader = Pick<Controller, "records" | "artwork">;
export function Picture({
  source,
  controller,
  large = false,
  square = false,
}: {
  source: Artwork;
  controller: Reader;
  large?: boolean;
  square?: boolean;
}) {
  const c = palettes[useColorScheme() === "dark" ? "dark" : "light"];
  const [uri, setUri] = useState<string | null>();
  useEffect(() => {
    const task = new AbortController();
    const timeout = setTimeout(() => {
      task.abort();
      setUri(null);
    }, 20000);
    void controller
      .artwork(source, large ? 800 : square ? 400 : 200, task.signal)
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
  }, [controller, source, large, square]);
  return (
    <View
      style={{
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        backgroundColor: c.tray,
        borderRadius: 16,
        ...(square
          ? { width: "100%", aspectRatio: 1 }
          : large
            ? {
                width: "100%",
                aspectRatio: Math.max(
                  0.7,
                  Math.min(2, source.width / source.height),
                ),
              }
            : { width: 82, height: 82 }),
      }}
    >
      {uri ? (
        <Image
          source={{ uri }}
          style={{ width: "100%", height: "100%" }}
          cachePolicy="none"
          contentFit={large ? "contain" : "cover"}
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
          numberOfLines={large ? 5 : 3}
        >
          {source.alt}
        </Text>
      ) : (
        <ActivityIndicator color={c.muted} />
      )}
    </View>
  );
}
