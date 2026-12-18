import { useCallback, useEffect, useRef } from "react";
import { WebView } from "react-native-webview";
import { z } from "zod";

export function Challenge({
  url,
  onResult,
}: {
  url: string;
  onResult: (token?: string) => void;
}) {
  const finished = useRef(false);
  const finish = useCallback(
    (token?: string) => {
      if (!finished.current) {
        finished.current = true;
        onResult(token);
      }
    },
    [onResult],
  );
  useEffect(() => {
    const timer = setTimeout(() => finish(), 120000);
    return () => clearTimeout(timer);
  }, [finish]);
  return (
    <WebView
      incognito
      style={{ height: 158, flex: 0 }}
      source={{ uri: url }}
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={(event) =>
        event.url === url ||
        (!event.isTopFrame &&
          (event.url.startsWith("https://challenges.cloudflare.com/") ||
            event.url === "about:blank" ||
            event.url === "about:srcdoc"))
      }
      onError={() => finish()}
      onHttpError={() => finish()}
      onMessage={({ nativeEvent }) => {
        if (nativeEvent.url !== url) return;
        try {
          const message = z
            .strictObject({ token: z.string().max(2048) })
            .parse(JSON.parse(nativeEvent.data));
          finish(message.token);
        } catch {
          finish();
        }
      }}
    />
  );
}
