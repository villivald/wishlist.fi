import { Image } from "expo-image";
import { StatusBar } from "expo-status-bar";
import { SymbolView } from "expo-symbols";
import { useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  Text,
  View,
  useColorScheme,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Locale } from "@/i18n/config";
import { createText } from "@/i18n/text";
import { formatWishPrice } from "@/features/wish/utils/money";
import { useRecords } from "./use-records";
import { covers } from "../prototype/themes";
import { Button, Label, Row, logos, palettes, styles } from "../prototype/ui";
import { Picture, type Reader } from "./artwork";
import type { Content, Destination } from "./load";
import type { Navigation } from "./navigation";

import type { OwnerMode } from "../auth/api";
import { ShareRecord } from "./share";
import type { Change } from "./changes";
import type { EditorTarget } from "./editor";
type Props = {
  ownerMode?: OwnerMode;
  origin: string;
  edit?: (target: EditorTarget) => void;
  submit?: (input: Change) => void;
  disabled?: boolean;
  target: Destination;
  nav: Pick<Navigation, "open" | "back" | "account" | "paginate">;
  controller: Reader;
  locale: Locale;
  username?: string;
};
type Wish = Extract<Content, { kind: "list" }>["collection"]["items"][number];
type List = Extract<Content, { kind: "list" }>["list"];

export function RecordsScreen({
  ownerMode,
  origin,
  target,
  controller,
  nav,
  locale,
  username,
  edit,
  submit,
  disabled,
}: Props) {
  const { result, refresh } = useRecords(controller, target);
  const [linkFailed, setLinkFailed] = useState(false);
  const theme = useColorScheme() === "dark" ? "dark" : "light";
  const c = palettes[theme];
  const { width, fontScale, height } = useWindowDimensions();
  const inline = fontScale > 1.55 || height < 600;
  const compact = width < 360 || fontScale > 1.3;
  const t = createText(locale);
  const tr = (en: string, fi: string) => (locale === "fi" ? fi : en);
  const heading = (title: string) => (
    <Text
      accessibilityRole="header"
      style={[styles.heading, { fontSize: 34, lineHeight: 40, color: c.ink }]}
    >
      {title}
    </Text>
  );
  const note = (text: string) => (
    <Text style={[styles.text, styles.note, { color: c.muted }]}>{text}</Text>
  );
  const body = (text: string) => (
    <Text style={[styles.text, styles.body, { color: c.ink }]}>{text}</Text>
  );
  const action = (label: string, onPress: () => void, link = false) => (
    <Pressable
      accessibilityRole={link ? "link" : "button"}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: pressed ? c.tray : c.surface, borderColor: c.edge },
      ]}
    >
      <Text
        style={[
          styles.text,
          styles.bold,
          { textAlign: "center", color: c.ink },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
  function row(
    id: string,
    title: string,
    picture: ReactNode,
    info: ReactNode,
    onPress: () => void,
  ) {
    return (
      <Pressable
        testID={`record-${id}`}
        key={id}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => ({
          backgroundColor: pressed ? c.tray : c.surface,
          borderWidth: 1,
          borderColor: c.border,
          borderRadius: 22,
          padding: 13,
          gap: 14,
          flexDirection: compact ? "column" : "row",
          alignItems: compact ? "flex-start" : "center",
          minHeight: 70,
        })}
      >
        {picture}
        <View
          style={{
            flex: compact ? undefined : 1,
            gap: 5,
            width: compact ? "100%" : undefined,
          }}
        >
          <Text style={[styles.title, { color: c.ink }]}>{title}</Text>
          {info}
        </View>
        {!compact && (
          <SymbolView name="chevron.right" size={15} tintColor={c.muted} />
        )}
      </Pressable>
    );
  }
  function access(
    list: Pick<List, "access" | "availableWishCount" | "reservationsEnabled">,
  ) {
    const label = {
      PUBLIC: t("Public"),
      PRIVATE: tr("Invited people", "Kutsutut"),
      HIDDEN: t("Hidden"),
    }[list.access];
    const available = tr(
      `${list.availableWishCount} available`,
      `Vapaana ${list.availableWishCount}`,
    );
    return note(
      `${label} · ${list.reservationsEnabled ? available : tr("Reservations off", "Varaukset pois käytöstä")}`,
    );
  }
  function status(state: Wish["reservation"]["state"]) {
    const label = {
      available: tr("Available", "Vapaana"),
      disabled: tr("Cannot be reserved", "Ei varattavissa"),
      reserved: t("Reserved"),
      mine: t("Reserved by you"),
      group: t("Group reservation"),
    }[state];
    return (
      <View
        style={{
          alignSelf: "flex-start",
          paddingHorizontal: 10,
          paddingVertical: 4,
          backgroundColor:
            c.tones[state === "available" ? 2 : state === "disabled" ? 1 : 0],
          borderRadius: 10,
        }}
      >
        <Text style={[styles.text, styles.note, styles.bold, { color: c.ink }]}>
          {label}
        </Text>
      </View>
    );
  }
  function price(wish: Pick<Wish, "priceMinor" | "currency" | "priority">) {
    const details = [
      wish.priceMinor !== null
        ? formatWishPrice(wish.priceMinor, wish.currency, t)
        : null,
      wish.priority ? `${t("Priority")} ${wish.priority}/5` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return details ? note(details) : null;
  }
  function state(wish: Wish) {
    return (
      <View style={styles.row}>
        {status(wish.reservation.state)}
        {wish.management?.hidden && note(t("Hidden"))}
        {wish.management?.fulfilled && note(t("Fulfilled"))}
      </View>
    );
  }
  function picture(source: Wish["image"], large = false) {
    return source ? (
      <Picture
        key={source.id}
        source={source}
        large={large}
        controller={controller}
      />
    ) : null;
  }
  function page(data: Exclude<Content, { kind: "wish" }>) {
    const { page, totalPages, hasNextPage, items } = data.collection;
    if (!items.length && page > 1)
      return (
        <>
          {body(tr("This page is empty now.", "Tämä sivu on nyt tyhjä."))}
          {action(
            tr("Return to the last page", "Palaa viimeiselle sivulle"),
            () => nav.paginate(Math.min(totalPages, page - 1)),
          )}
        </>
      );
    if (!items.length) {
      if (ownerMode === "read" && data.kind === "lists")
        return body(
          tr(
            "No lists yet. Create your first list on wishlist.fi.",
            "Ei vielä listoja. Luo ensimmäinen listasi osoitteessa wishlist.fi.",
          ),
        );
      if (data.kind === "lists")
        return (
          <View
            style={{
              backgroundColor: c.tones[0],
              borderRadius: 22,
              overflow: "hidden",
            }}
          >
            <Image
              source={covers.classic}
              contentFit="cover"
              style={{ width: "100%", height: 156 }}
            />
            <View style={{ padding: 20, gap: 8 }}>
              <Text style={[styles.title, { color: c.ink }]}>
                {tr("Your first list", "Ensimmäinen listasi")}
              </Text>
              {body(
                ownerMode === "create"
                  ? tr(
                      "Name your private list, then add a wish.",
                      "Nimeä yksityinen listasi ja lisää toive.",
                    )
                  : tr(
                      "Choose a name and who can see it. Then add your first wish.",
                      "Valitse nimi ja näkyvyys. Lisää sitten ensimmäinen toiveesi.",
                    ),
              )}
            </View>
          </View>
        );
      return body(
        data.kind === "reservations"
          ? tr("No active reservations.", "Ei voimassa olevia varauksia.")
          : t("No wishes yet"),
      );
    }
    if (page === 1 && !hasNextPage) return null;
    return (
      <View style={styles.row}>
        {page > 1 &&
          action(tr("Previous", "Edellinen"), () => nav.paginate(page - 1))}
        {note(`${page} / ${totalPages}`)}
        {hasNextPage &&
          action(tr("Next", "Seuraava"), () => nav.paginate(page + 1))}
      </View>
    );
  }
  function reservationAction() {
    if (ownerMode) return null;
    if (!result || typeof result === "string" || result.kind !== "wish")
      return null;
    const { wish } = result;
    const { reservation } = wish;
    const ids = { listId: wish.wishlist.id, wishId: wish.id };
    if (!submit)
      return reservation.state === "available" ? (
        <Button
          kind="primary"
          label={tr("Sign in to reserve", "Kirjaudu sisään varataksesi")}
          onPress={nav.account}
        />
      ) : null;
    if (reservation.state === "available")
      return (
        <Button
          kind="primary"
          icon="gift"
          label={tr("Reserve wish", "Varaa toive")}
          disabled={disabled}
          testID="reserve-wish"
          onPress={() => submit({ kind: "reserve", ...ids })}
        />
      );
    if (reservation.state !== "mine") return null;
    return (
      <Button
        kind="danger"
        label={t("Cancel reservation")}
        disabled={disabled}
        testID="cancel-reservation"
        onPress={() =>
          Alert.alert(
            tr("Cancel reservation?", "Perutaanko varaus?"),
            wish.title,
            [
              { text: tr("Keep reservation", "Pidä varaus"), style: "cancel" },
              {
                text: t("Cancel reservation"),
                style: "destructive",
                onPress: () =>
                  submit({
                    kind: "cancel",
                    ...ids,
                    reservationId: reservation.reservationId,
                  }),
              },
            ],
          )
        }
      />
    );
  }
  const reservation = reservationAction();
  function content(data: Content) {
    switch (data.kind) {
      case "lists":
        return (
          <>
            <Row>
              <View style={{ flexShrink: 1 }}>{heading(t("My lists"))}</View>
              {edit && (
                <Button
                  label={t("Create list")}
                  kind="primary"
                  icon="plus"
                  compact
                  testID="create-list"
                  onPress={() => edit({ kind: "list" })}
                />
              )}
            </Row>
            {data.collection.items.map((list) =>
              row(
                list.id,
                list.title,
                picture(list.image ?? list.previewImages[0]) ?? (
                  <Image
                    source={covers[list.theme]}
                    style={{ width: 82, height: 82, borderRadius: 16 }}
                  />
                ),
                <>
                  {list.ownerUsername && note(`@${list.ownerUsername}`)}
                  {access(list)}
                </>,
                () => nav.open({ kind: "list", listId: list.id, page: 1 }),
              ),
            )}
            {page(data)}
          </>
        );
      case "reservations":
        return (
          <>
            {heading(t("My reservations"))}
            {data.collection.items.map(({ id, wishlist, wish, groupEnabled }) =>
              row(
                id,
                wish.title,
                picture(wish.image),
                <>
                  {note(wishlist.title)}
                  {price(wish)}
                  {status(groupEnabled ? "group" : "mine")}
                </>,
                () =>
                  nav.open({
                    kind: "wish",
                    listId: wishlist.id,
                    wishId: wish.id,
                  }),
              ),
            )}
            {page(data)}
          </>
        );
      case "list": {
        const { list } = data;
        return (
          <>
            {list.image ? (
              picture(list.image, true)
            ) : (
              <Image
                source={covers[list.theme]}
                style={{ width: "100%", height: 124, borderRadius: 18 }}
              />
            )}
            <View style={{ gap: 6 }}>
              {heading(list.title)}
              {list.ownerUsername && note(`@${list.ownerUsername}`)}
              {access(list)}
            </View>
            {list.description && body(list.description)}
            {list.canManage && edit && (!ownerMode || list.canAddOwnerWish) && (
              <Button
                kind="primary"
                label={t("Add wish")}
                icon="plus"
                testID="add-wish"
                onPress={() => edit({ kind: "wish", listId: list.id })}
              />
            )}
            {!ownerMode && (
              <ShareRecord
                origin={origin}
                locale={locale}
                target={{ kind: "list", listId: list.id, page: 1 }}
              />
            )}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
              {data.collection.items.map((wish) => (
                <Pressable
                  key={wish.id}
                  testID={`record-${wish.id}`}
                  accessibilityRole="button"
                  onPress={() =>
                    nav.open({ kind: "wish", listId: list.id, wishId: wish.id })
                  }
                  style={({ pressed }) => ({
                    width: compact ? "100%" : "48%",
                    gap: 8,
                    backgroundColor: pressed ? c.tray : c.surface,
                    borderWidth: 1,
                    borderColor: c.border,
                    borderRadius: 18,
                    overflow: "hidden",
                  })}
                >
                  {wish.image ? (
                    <Picture
                      key={wish.image.id}
                      source={wish.image}
                      square
                      controller={controller}
                    />
                  ) : (
                    <View
                      style={{
                        width: "100%",
                        aspectRatio: 1,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: c.tones[1],
                      }}
                    >
                      <SymbolView name="gift" size={48} tintColor={c.ink} />
                    </View>
                  )}
                  <View
                    style={{ gap: 6, paddingHorizontal: 10, paddingBottom: 12 }}
                  >
                    <Label kind="title">{wish.title}</Label>
                    {price(wish)}
                    {state(wish)}
                  </View>
                </Pressable>
              ))}
            </View>
            {page(data)}
          </>
        );
      }
      case "wish": {
        const { wish } = data;
        const productUrl = wish.externalUrl;
        return (
          <>
            {picture(wish.image, true)}
            {heading(wish.title)}
            {price(wish)}
            {state(wish)}
            {wish.description && body(wish.description)}
            {!ownerMode && (
              <ShareRecord
                origin={origin}
                locale={locale}
                target={{
                  kind: "wish",
                  listId: wish.wishlist.id,
                  wishId: wish.id,
                }}
              />
            )}
            {productUrl &&
              action(
                tr("Open product page", "Avaa tuotesivu"),
                () => {
                  setLinkFailed(false);
                  void Linking.openURL(productUrl).catch(() =>
                    setLinkFailed(true),
                  );
                },
                true,
              )}
            {linkFailed && (
              <Text
                accessibilityRole="alert"
                style={[styles.text, { color: c.danger }]}
              >
                {tr("Couldn’t open the link.", "Linkkiä ei voitu avata.")}
              </Text>
            )}
            {action(
              tr(
                `Open list · ${wish.wishlist.title}`,
                `Avaa lista · ${wish.wishlist.title}`,
              ),
              () =>
                nav.open({ kind: "list", listId: wish.wishlist.id, page: 1 }),
            )}
          </>
        );
      }
    }
  }
  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={{ flex: 1, backgroundColor: c.paper }}
    >
      <StatusBar style={theme === "dark" ? "light" : "dark"} />
      <View
        style={[
          styles.header,
          { paddingTop: 5, paddingRight: __DEV__ ? 64 : 16 },
        ]}
      >
        {nav.back ? (
          action(tr("Back", "Takaisin"), nav.back)
        ) : (
          <Image
            source={logos[theme]}
            accessible
            accessibilityLabel="Wishlist"
            style={{ width: 146, height: 34 }}
            contentFit="contain"
          />
        )}
        <Row>
          <Button
            icon="person.crop.circle"
            label={username ? t("Account") : t("Sign in")}
            kind="plain"
            iconOnly
            onPress={nav.account}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr("Refresh", "Päivitä")}
            onPress={refresh}
            style={({ pressed }) => ({
              padding: 10,
              minWidth: 44,
              minHeight: 44,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <SymbolView name="arrow.clockwise" size={24} tintColor={c.ink} />
          </Pressable>
        </Row>
      </View>
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 18,
          paddingTop: 8,
          paddingBottom: 24,
          alignSelf: "center",
          width: "100%",
          maxWidth: 570,
          gap: 14,
        }}
      >
        <View style={styles.row}>
          {!nav.back && username && note(`@${username}`)}
          {note(
            ownerMode === "create"
              ? tr("Private lists only", "Vain yksityiset listat")
              : ownerMode
                ? tr("Read only", "Vain luku")
                : tr("Test data", "Testitiedot"),
          )}
        </View>
        {!result ? (
          <ActivityIndicator
            accessibilityLabel={tr("Loading", "Ladataan")}
            color={c.ink}
          />
        ) : typeof result === "string" ? (
          <>
            <Text
              accessibilityRole="alert"
              style={[styles.text, styles.body, { color: c.ink }]}
            >
              {result === "missing"
                ? tr(
                    "This item is no longer available to you.",
                    "Tämä kohde ei ole enää saatavillasi.",
                  )
                : tr(
                    "Couldn’t load your data. Check your connection.",
                    "Tietojen lataus ei onnistunut. Tarkista verkkoyhteys.",
                  )}
            </Text>
            {action(t("Try again"), refresh)}
            {!username &&
              result === "missing" &&
              action(t("Sign in"), nav.account)}
          </>
        ) : (
          content(result)
        )}
        {inline && reservation}
      </ScrollView>
      {!inline && reservation && (
        <View style={[styles.action, { borderColor: c.border }]}>
          {reservation}
        </View>
      )}
    </SafeAreaView>
  );
}
