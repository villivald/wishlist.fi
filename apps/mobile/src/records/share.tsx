import { ActionRow } from "./rows";
import { setStringAsync } from "expo-clipboard";
import { useState } from "react";
import { AccessibilityInfo, Alert, Share, Text, View } from "react-native";
import type { Locale } from "@/i18n/config";
import { Button, styles, useControls } from "../prototype/ui";
import {
  liveWebsite,
  parseGuestLink,
  parseRecordLink,
  receiveLink,
  recordLink,
  website,
  type RecordTarget,
} from "./links";
import { phoneTestWebsite } from "./test-links";

export function promptForLink(
  origin: string,
  locale: Locale,
  openGuest: (token: string, locale: Locale) => void,
) {
  const fi = locale === "fi";
  Alert.prompt(
    fi ? "Avaa linkki" : "Open link",
    fi
      ? "Liitä Wishlistin testilinkki listaan, toiveeseen, ryhmävaraukseen tai kutsuun tai liitä vieraslinkki."
      : "Paste a Wishlist test link for a list, wish, group reservation, invitation or guest view.",
    [
      { text: fi ? "Peru" : "Cancel", style: "cancel" },
      {
        text: fi ? "Avaa" : "Open",
        onPress: (value?: string) => {
          const guest = parseGuestLink(value ?? "", origin);
          if (guest) return openGuest(guest.token, guest.locale);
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

export function ShareLinkRow({
  locale,
  url,
  kind,
  disabled,
  divider,
  testID,
}: {
  locale: Locale;
  url: string;
  kind: "wish" | "list" | "person";
  disabled?: boolean;
  divider?: boolean;
  testID?: string;
}) {
  const { t } = useControls();
  const fi = locale === "fi";
  const [expanded, expand] = useState(false);
  const title =
    kind === "person"
      ? fi
        ? "Jaa julkiset listat"
        : "Share public lists"
      : kind === "list"
        ? fi
          ? "Jaa lista"
          : "Share list"
        : t("Share wish");
  return (
    <>
      <ActionRow
        icon="square.and.arrow.up"
        label={title}
        disabled={disabled}
        divider={divider}
        testID={testID}
        spokenLabel={kind === "wish" ? title : undefined}
        detail={
          kind === "person" ? undefined : t("The link doesn’t change access.")
        }
        onPress={async () => {
          try {
            // Pass the complete address as text so Copy also works in plain-text fields.
            await Share.share({ message: url });
            expand(false);
          } catch {
            expand(true);
          }
        }}
      />
      {expanded && <LinkActions locale={locale} url={url} copyOnly />}
    </>
  );
}

export function ShareRecord({
  origin,
  locale,
  target,
  standalone = false,
  children,
  hidden = false,
}: {
  standalone?: boolean;
  children?: React.ReactNode;
  hidden?: boolean;
  origin: string;
  locale: Locale;
  target: RecordTarget;
}) {
  const { c } = useControls();
  const fi = locale === "fi";
  const [expanded, expand] = useState(standalone);
  const url = recordLink(origin, locale, target);
  const phone = phoneTestWebsite(origin);
  if (target.kind === "wish")
    return <ShareLinkRow kind="wish" locale={locale} url={url} />;
  const title = fi ? "Jaa lista" : "Share list";
  const trigger = (
    <Button
      label={title}
      icon="square.and.arrow.up"
      onPress={() => {
        expand(!expanded);
      }}
    />
  );
  return (
    <View style={{ gap: 10 }}>
      {!standalone && trigger}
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
          {children}
          <LinkActions url={url} locale={locale} primary={standalone} />
        </>
      )}
    </View>
  );
}
export function LinkActions({
  locale,
  url,
  primary = false,
  copyOnly = false,
}: {
  locale: Locale;
  url: string;
  primary?: boolean;
  copyOnly?: boolean;
}) {
  const { c } = useControls();
  const fi = locale === "fi";
  const [feedback, show] = useState("");
  const manual = fi
    ? "Valitse linkki ja kopioi se."
    : "Select the link and copy it manually.";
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
  return (
    <>
      <Text selectable style={[styles.text, styles.body, { color: c.ink }]}>
        {url}
      </Text>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          rowGap: 8,
          columnGap: primary ? "3%" : 8,
        }}
      >
        <Button
          compact={!primary}
          paired={primary}
          label={fi ? "Kopioi linkki" : "Copy link"}
          icon="doc.on.doc"
          onPress={() => void copy()}
        />
        {!copyOnly && (
          <Button
            compact={!primary}
            paired={primary}
            kind={primary ? "primary" : "outline"}
            icon="square.and.arrow.up"
            label={
              primary
                ? fi
                  ? "Jaa linkki"
                  : "Share link"
                : fi
                  ? "Jaa…"
                  : "Share…"
            }
            onPress={() => {
              show("");
              void Share.share({ url }).catch(() => show(manual));
            }}
          />
        )}
      </View>
      {!!feedback && (
        <Text style={[styles.text, styles.note, { color: c.ink }]}>
          {feedback}
        </Text>
      )}
    </>
  );
}
