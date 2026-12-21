import { setStringAsync } from "expo-clipboard";
import { useState, type ReactNode } from "react";
import { AccessibilityInfo, Alert, Share, Text, View } from "react-native";
import type { Locale } from "@/i18n/config";
import { Button, Row, styles, useControls } from "../prototype/ui";
import {
  liveWebsite,
  parseRecordLink,
  receiveLink,
  recordLink,
  website,
  type RecordTarget,
} from "./links";
import { phoneTestWebsite } from "./test-links";

export function promptForLink(origin: string, locale: Locale) {
  const fi = locale === "fi";
  Alert.prompt(
    fi ? "Avaa linkki" : "Open link",
    fi
      ? "Liitä Wishlistin testilinkki listaan tai toiveeseen."
      : "Paste a Wishlist test link to a list or wish.",
    [
      { text: fi ? "Peru" : "Cancel", style: "cancel" },
      {
        text: fi ? "Avaa" : "Open",
        onPress: (value?: string) => {
          const link = parseRecordLink(value ?? "", origin);
          if (link) receiveLink(link);
          else
            Alert.alert(
              fi ? "Linkkiä ei voitu avata" : "Couldn’t open this link",
              fi
                ? "Tarkista linkki. Avaa muut linkit selaimessa."
                : "Check the link. Open other links in your browser.",
            );
        },
      },
    ],
    "plain-text",
    "",
    "url",
  );
}

export function ShareRecord({
  origin,
  locale,
  target,
  settings,
  accessPanel,
  hidden = false,
}: {
  settings?: ReactNode;
  accessPanel?: ReactNode;
  hidden?: boolean;
  origin: string;
  locale: Locale;
  target: RecordTarget;
}) {
  const { c } = useControls();
  const fi = locale === "fi";
  const [expanded, expand] = useState(false);
  const [feedback, show] = useState("");
  const url = recordLink(origin, locale, target);
  const phone = phoneTestWebsite(origin);
  const manual = fi
    ? "Valitse linkki ja kopioi se."
    : "Select the link and copy it manually.";
  const title =
    target.kind === "list"
      ? fi
        ? "Jaa lista"
        : "Share list"
      : fi
        ? "Jaa toive"
        : "Share wish";
  async function copy() {
    try {
      if (await setStringAsync(url)) {
        const message = fi ? "Linkki kopioitu" : "Link copied";
        show(message);
        AccessibilityInfo.announceForAccessibility(message);
        return;
      }
    } catch {
      /* The selectable address remains available below. */
    }
    show(manual);
  }
  const trigger = (
    <Button
      compact={!!settings}
      label={accessPanel ? (fi ? "Jako ja pääsy" : "Share & access") : title}
      icon="square.and.arrow.up"
      onPress={() => {
        expand(!expanded);
        show("");
      }}
    />
  );
  return (
    <View style={{ gap: 10 }}>
      {settings ? (
        <Row>
          {settings}
          {trigger}
        </Row>
      ) : (
        trigger
      )}
      {expanded && accessPanel}
      {expanded && hidden && (
        <Text style={[styles.text, styles.note, { color: c.muted }]}>
          {fi
            ? "Muuta näkyvyyttä ennen listan jakamista."
            : "Change visibility before sharing this list."}
        </Text>
      )}
      {expanded && !hidden && (
        <>
          <Text style={[styles.text, styles.note, { color: c.muted }]}>
            {fi
              ? "Kuka tahansa voi nähdä julkisen sisällön. Linkki ei anna käyttöoikeuksia yksityiseen sisältöön."
              : "Anyone can view public content. This link gives no extra access to private content."}
          </Text>
          {website(origin) !== liveWebsite && (
            <Text style={[styles.text, styles.note, { color: c.muted }]}>
              {phone && url.startsWith(`${phone}/`)
                ? fi
                  ? "Testilinkki. Avaa se Muistiinpanoista testi-iPhonessa."
                  : "Test link. Open it from Notes on the test iPhone."
                : fi
                  ? "Testilinkki toimii kehitys-Macissa tai liitettynä Wishlist Sessionsiin."
                  : "Test link. Open on the development Mac or paste in Wishlist Sessions."}
            </Text>
          )}
          <Text selectable style={[styles.text, styles.body, { color: c.ink }]}>
            {url}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Button
              label={fi ? "Kopioi linkki" : "Copy link"}
              icon="doc.on.doc"
              onPress={() => void copy()}
            />
            <Button
              label={fi ? "Jaa…" : "Share…"}
              onPress={() => {
                show("");
                void Share.share({ url }).catch(() => show(manual));
              }}
            />
          </View>
          {!!feedback && (
            <Text style={[styles.text, styles.note, { color: c.ink }]}>
              {feedback}
            </Text>
          )}
        </>
      )}
    </View>
  );
}
