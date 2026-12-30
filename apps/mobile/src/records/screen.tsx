import { WishActions } from "./wish-actions";
import type { HoldHandler, HoldPhase } from "./wish-hold";
import { liveWebsite } from "./links";
import type { WishTarget } from "./wish-edit";
import { WishFilters } from "./wish-filters";
import { Image, type ImageRef } from "expo-image";
import { StatusBar } from "expo-status-bar";
import { SymbolView } from "expo-symbols";
import {
  useState,
  useEffect,
  useRef,
  type ComponentRef,
  type ReactNode,
} from "react";
import {
  AccessibilityInfo,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SwipePages } from "../use-horizontal";
import Animated, { FadeIn } from "react-native-reanimated";
import type { Locale } from "@/i18n/config";
import { ListPreview, Byline, PublicProfile } from "./discovery";
import { Pagination } from "./pagination";
import { Collection, CollectionHeader } from "./collection";
import { formatWishPrice } from "@/features/wish/utils/money";
import { PageTransition, useTabContent } from "../tab-transition";
import { categories, emptyFavorite, type TabRead } from "./tab-read";
import { useCategorySwipe } from "./use-category-swipe";
import { useRecords } from "./use-records";
import { ThemeBanner } from "../theme-choices";
import { ActionRow } from "./rows";
import {
  FocusContext,
  Button,
  Label,
  Panel,
  Toggle,
  Notice,
  Row,
  logos,
  palettes,
  styles,
  useControls,
} from "../prototype/ui";
import { Picture, type PictureSize, type Reader } from "./artwork";
import type { Content, Destination, ListRow } from "./load";
import type { Navigation } from "./navigation";

import type { OwnerMode } from "../auth/api";
import type { SendBlock } from "../auth/blocked-accounts";
import { ReportMenu, type SendReport } from "./report-menu";
import { LeaveList, type LeaveAction } from "./leave-list";
import { ListCounts } from "./list-counts";
import { GroupInvitations } from "./groups";
import type { GroupTarget } from "./links";
import { IncomingInvitations, type SharingTarget } from "./sharing";
import { ShareRecord } from "./share";
import { Card, Grid, StatusBadge } from "../cards";
import { spokenWishInfo } from "../prototype/library";
import { FavoriteButton, type SendFavorite } from "./favorite";
import type { EditorTarget } from "./editor";
type Props = {
  reopenDraft?: () => void;
  tabRead?: TabRead;
  prepareCategories?: boolean;
  bottomBar?: number;
  logo?: ImageRef | null;
  ownerMode?: OwnerMode;
  origin: string;
  edit?: (
    target:
      | EditorTarget
      | WishTarget
      | GroupTarget
      | SharingTarget
      | { kind: "settings"; listId: string },
  ) => void;

  disabled?: boolean;
  target: Destination;
  nav: Navigation;
  controller: Reader;
  locale: Locale;
  groupInbox?: React.ComponentProps<typeof GroupInvitations>["load"];
  incoming?: React.ComponentProps<typeof IncomingInvitations>["load"];
  favorite?: SendFavorite;
  report?: SendReport;
  block?: SendBlock;
  leave?: LeaveAction;
  username?: string;
  accountAvatar?: ReactNode;
  unverified?: boolean;
};
type Wish = Extract<Content, { kind: "list" }>["collection"]["items"][number];
type List = Extract<Content, { kind: "list" }>["list"];

// Keep short reads silent. Slow reads occupy the same space as the incoming
// cards, without exposing old results or moving the controls above them.
// For an unprepared page, reserve the grid immediately, but let quick
// responses arrive before presenting a full-contrast loading state.
const revealSlowGrid = FadeIn.duration(220);

export function LoadingRecords({
  target,
  immediate = false,
  preview = false,
  category = false,
}: {
  target?: Destination;
  immediate?: boolean;
  preview?: boolean;
  category?: boolean;
}) {
  // Keep the shapes mounted if a slow read outlasts the handoff.
  const [entering] = useState(immediate || category);
  const [slow, show] = useState(false);
  const { c, t, reduceMotion } = useControls();
  const { width, fontScale } = useWindowDimensions();
  const label = t.locale === "fi" ? "Ladataan…" : "Loading…";
  useEffect(() => {
    const timer = setTimeout(() => {
      show(true);
      if (!preview) AccessibilityInfo.announceForAccessibility(label);
    }, 450);
    return () => clearTimeout(timer);
  }, [label, preview]);
  if (!slow && !entering) return null;
  const collection = target?.kind === "browse" || target?.kind === "favorites";
  const tile = collection && target.view !== "people";
  const wide = tile || width / fontScale < 290;
  const fill = { backgroundColor: c.tray, borderRadius: 8 };
  const row = (
    <View
      style={[
        styles.panel,
        !wide && styles.split,
        {
          padding: 11,
          backgroundColor: c.surface,
          borderColor: c.border,
          width: tile && width / fontScale >= 335 ? "48%" : "100%",
        },
      ]}
    >
      <View
        style={[
          tile ? styles.hero : styles.thumb,
          tile && target.view !== "wishes" && { aspectRatio: 4 / 3 },
          fill,
        ]}
      />
      <View style={wide ? { gap: 6 } : styles.copy}>
        <View style={[fill, { width: "80%", height: 20 }]} />
        <View style={[fill, { width: "55%", height: 14 }]} />
      </View>
    </View>
  );
  const shapes = (
    <View
      accessible={slow}
      accessibilityLabel={slow ? label : undefined}
      accessibilityState={{ busy: true }}
    >
      <View accessibilityElementsHidden style={{ gap: 14 }}>
        {tile ? (
          <Grid>
            {row}
            {row}
          </Grid>
        ) : (
          row
        )}
        {slow && <Label kind="note">{label}</Label>}
      </View>
    </View>
  );
  return category && !reduceMotion ? (
    <Animated.View entering={revealSlowGrid}>{shapes}</Animated.View>
  ) : (
    shapes
  );
}

export function RecordsScreen({
  bottomBar = 0,
  reopenDraft,
  tabRead,
  prepareCategories,
  logo,
  ownerMode,
  origin,
  target,
  controller,
  nav,
  locale,
  username,
  incoming,
  groupInbox,
  favorite,
  report,
  block,
  leave,
  accountAvatar,
  unverified,
  edit,
  disabled,
}: Props) {
  const [screenReader, setScreenReader] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then(setScreenReader);
    const subscription = AccessibilityInfo.addEventListener(
      "screenReaderChanged",
      setScreenReader,
    );
    return () => subscription.remove();
  }, []);
  const {
    result,
    refresh,
    recheck,
    pull,
    pulling,
    counts,
    pendingOwnRows,
    switchingCategory,
  } = useRecords(controller, target, locale, tabRead);
  const enteringTab = useTabContent(result !== undefined);
  const swipe = useCategorySwipe(
    target,
    tabRead,
    nav,
    prepareCategories &&
      !enteringTab &&
      !pulling &&
      !disabled &&
      typeof result === "object" &&
      result.kind === "collection"
      ? result
      : undefined,
  );
  const [linkFailed, setLinkFailed] = useState(false);
  const { c, t, reduceMotion } = useControls();
  const theme = c.paper === palettes.dark.paper ? "dark" : "light";
  // Use the existing window insets on the first layout. A newly mounted
  // native safe area can otherwise clamp a restored offset before applying
  // the top inset, leaving the last row partly behind the tab bar.
  const insets = useSafeAreaInsets();
  const [initialTarget] = useState(target);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const currentPage =
    target.kind === "favorites" || target.kind === "browse"
      ? target.page
      : undefined;
  const previousPage = useRef(currentPage);
  useEffect(() => {
    // A direct jump can replace a full page with another full page before
    // iOS has had a chance to reset the scroll position.
    if (previousPage.current !== currentPage)
      scroll.current?.scrollTo({ y: 0, animated: false });
    previousPage.current = currentPage;
  }, [currentPage]);
  const [initialOffset] = useState(() => {
    const y = nav.offsets.get(target);
    return y ? { x: 0, y } : undefined;
  });

  const restored = useRef(false);
  const focus = useRef<ComponentRef<typeof Pressable>>(null);
  const [originControl] = useState(() => nav.origins.get(target));
  const { width, fontScale, height } = useWindowDimensions();
  const inline = fontScale > 1.55 || height < 600;
  const compact = width < 360 || fontScale > 1.3;
  const tr = (en: string, fi: string) => (locale === "fi" ? fi : en);
  const accessLabel = unverified ? t("Verify email") : t("Sign in");
  const heading = (title: string) => <Label kind="heading">{title}</Label>;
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
  function access(list: Pick<List, "access">) {
    return {
      PUBLIC: t("Public"),
      PRIVATE: tr("Invited people", "Kutsutut"),
      HIDDEN: t("Hidden"),
    }[list.access];
  }
  function status(state: Wish["reservation"]["state"]) {
    return {
      available: tr("Available", "Vapaana"),
      disabled: tr("Cannot be reserved", "Ei varattavissa"),
      reserved: t("Reserved"),
      mine: t("Reserved by you"),
      group: t("Group reservation"),
    }[state];
  }
  function price(wish: Pick<Wish, "priceMinor" | "currency" | "priority">) {
    return [
      wish.priority && `★ ${wish.priority}/5`,
      wish.priceMinor !== null
        ? formatWishPrice(wish.priceMinor, wish.currency, t)
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  function picture(source: Wish["image"], size: PictureSize = "thumbnail") {
    return source ? (
      <Picture
        key={source.id}
        source={source}
        size={size}
        controller={controller}
      />
    ) : null;
  }
  function page(
    data: Exclude<
      Content,
      { kind: "wish" | "collection" | "person" | "picks" | "owners" | "count" }
    >,
  ) {
    const { page, totalPages, items } = data.collection;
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
          <Panel tone={0}>
            <Label>
              {ownerMode
                ? tr(
                    "Name your private list, then add a wish.",
                    "Nimeä yksityinen listasi ja lisää toive.",
                  )
                : tr(
                    "Start with a list for a special day or everyday ideas.",
                    "Luo lista juhlapäivää tai arjen ideoita varten.",
                  )}
            </Label>
          </Panel>
        );
      if (data.kind === "reservations")
        return (
          <Panel>
            <Label kind="title">
              {tr("No reservations yet", "Ei vielä varauksia")}
            </Label>
            {!ownerMode && (
              <Button
                label={t("Browse wishlists")}
                onPress={() => nav.select("browse", true)}
              />
            )}
          </Panel>
        );
      if (target.kind === "list" && target.onlyReserved)
        return body(tr("No reserved wishes.", "Ei varattuja toiveita."));
      return body(
        data.kind === "list" && data.list.canManage && edit
          ? tr(
              "Add your first wish above. A title is enough.",
              "Lisää ensimmäinen toiveesi yllä. Pelkkä nimi riittää.",
            )
          : t("No wishes yet"),
      );
    }
    return (
      <Pagination
        key={page}
        page={page}
        totalPages={totalPages}
        go={(number) => nav.paginate(number)}
      />
    );
  }
  function reservationAction() {
    if (ownerMode || typeof result !== "object" || result.kind !== "wish")
      return null;
    const { wish } = result;
    const booking = wish.reservation;
    // Keep Edit as the single primary action for managers.
    const kind = managing ? "outline" : "primary";
    if (booking.state === "group" && edit)
      return (
        <Button
          icon="person.2"
          testID="manage-group"
          kind={kind}
          label={t("Manage group reservation")}
          onPress={() =>
            edit({ kind: "group", reservationId: booking.reservationId })
          }
        />
      );
    if (wish.reservation.state === "mine" || wish.reservation.state === "group")
      return (
        <Button
          kind={kind}
          icon="gift"
          label={t("View my reservations")}
          onPress={() => nav.select("reservations", true)}
        />
      );
    if (wish.reservation.state !== "available") return null;
    return username ? (
      <Button
        kind={kind}
        icon="bookmark"
        label={tr("Reserve wish", "Varaa toive")}
        disabled={disabled}
        testID="reserve-wish"
        onPress={() =>
          nav.open({
            kind: "review",
            action: "reserve",
            wishId: wish.id,
            listId: wish.wishlist.id,
          })
        }
      />
    ) : (
      <Button
        kind={kind}
        icon="person.crop.circle"
        label={
          unverified
            ? tr("Verify email to reserve", "Vahvista sähköposti varataksesi")
            : tr("Sign in to reserve", "Kirjaudu sisään varataksesi")
        }
        onPress={nav.account}
      />
    );
  }
  const quick = useRef<HoldHandler>(null);
  const copy =
    !ownerMode && edit && !unverified
      ? (listId: string, wishId: string) =>
          edit({ kind: "manageWish", mode: "copy", listId, wishId })
      : undefined;
  const quickActions =
    copy && username && !disabled
      ? (listId: string, wishId: string, phase: HoldPhase) =>
          quick.current?.(phase, {
            kind: "wish",
            listId,
            wishId,
            from:
              target.kind === "browse"
                ? "browse"
                : target.kind === "list"
                  ? target.from
                  : undefined,
          })
      : undefined;
  const managing =
    !ownerMode &&
    edit &&
    typeof result === "object" &&
    result.kind === "wish" &&
    result.wish.management
      ? result.wish
      : undefined;
  const reservation =
    managing && edit ? (
      <Button
        kind="primary"
        icon="pencil"
        testID="edit-wish"
        label={t("Edit wish")}
        onPress={() =>
          edit({
            kind: "manageWish",
            mode: "edit",
            listId: managing.wishlist.id,
            wishId: managing.id,
          })
        }
      />
    ) : (
      reservationAction()
    );
  function listCards(items: readonly ListRow[]) {
    return items.map((list, index) => {
      if ("hidden" in list)
        return (
          <Panel key={list.membershipId ?? `hidden-${index}`}>
            <Label kind="title">{t("Hidden list")}</Label>
            <Label kind="note">
              {tr(
                "You’re a member. The owner has hidden this list for now.",
                "Olet jäsen. Omistaja on piilottanut listan toistaiseksi.",
              )}
            </Label>
            {leave && list.membershipId && (
              <LeaveList
                leave={leave}
                membershipId={list.membershipId}
                access="HIDDEN"
                canManage={false}
                title={t("Hidden list")}
              />
            )}
          </Panel>
        );
      const shared = "isOwner" in list && !list.isOwner;
      const role = shared
        ? list.canManage
          ? t("Admin")
          : t("Member")
        : t("Your list");

      return (
        <Card
          id={list.id}
          key={list.id}
          name={list.title}
          info={[
            shared && list.ownerUsername && `@${list.ownerUsername}`,
            `${role}\u00a0· ${access(list)}`,
          ]
            .filter(Boolean)
            .join("\n")}
          list={list}
          media={<ListPreview small list={list} controller={controller} />}
          onPress={() => nav.open({ kind: "list", listId: list.id, page: 1 })}
        />
      );
    });
  }
  function content(data: Content, destination: Destination) {
    switch (data.kind) {
      case "person":
        return (
          <PublicProfile
            profile={data.profile}
            favorite={favorite}
            recheck={recheck}
            report={report}
            block={block}
            refresh={refresh}
            controller={controller}
            nav={nav}
          />
        );
      case "collection":
        return (
          (destination.kind === "browse" ||
            destination.kind === "favorites") && (
            <Collection
              data={data.collection}
              target={destination}
              {...{ controller, nav, price, quickActions }}
            />
          )
        );
      case "lists": {
        const { items, page: current, hasNextPage } = data.collection;
        return (
          <>
            {reopenDraft && (
              <ActionRow
                icon="square.and.arrow.down"
                label={tr("Finish shared draft", "Viimeistele jaettu luonnos")}
                onPress={reopenDraft}
              />
            )}
            {listCards(items)}
            {incoming && edit && current === 1 && (
              <IncomingInvitations load={incoming} open={edit} />
            )}
            {page(data)}
            {target.kind === "lists" &&
              target.shared &&
              current === 1 &&
              !hasNextPage &&
              items.every((list) => "isOwner" in list && list.isOwner) &&
              note(tr("No shared lists yet.", "Ei vielä jaettuja listoja."))}
          </>
        );
      }
      case "reservations":
        return (
          <>
            {data.collection.items.map(
              ({ id, wishlist, wish, groupEnabled }) => (
                <Panel
                  key={id}
                  actionFooter={!ownerMode && (!groupEnabled || !!edit)}
                >
                  {groupEnabled && (ownerMode || !edit) && (
                    <Label kind="bold">{t("Group reservation")}</Label>
                  )}
                  <Card
                    inline
                    id={id}
                    quickActions={
                      quickActions
                        ? (phase) => quickActions(wishlist.id, wish.id, phase)
                        : undefined
                    }
                    name={wish.title}
                    media={picture(wish.image)}
                    info={[wishlist.title, price(wish)]
                      .filter(Boolean)
                      .join("\n")}
                    onPress={() =>
                      nav.open({
                        kind: "wish",
                        listId: wishlist.id,
                        wishId: wish.id,
                      })
                    }
                  />
                  {!ownerMode && groupEnabled && edit && (
                    <ActionRow
                      divider
                      icon="person.2"
                      tail={tr("Manage", "Hallitse")}
                      testID={`group-${id}`}
                      label={t("Group reservation")}
                      spokenLabel={`${t("Manage group reservation")}, ${wish.title}`}
                      onPress={() => edit({ kind: "group", reservationId: id })}
                    />
                  )}
                  {!ownerMode && !groupEnabled && (
                    <ActionRow
                      divider
                      icon="person"
                      tail={t("Cancel")}
                      label={tr("Individual reservation", "Oma varaus")}
                      spokenLabel={`${t("Cancel reservation")}, ${wish.title}`}
                      disabled={disabled}
                      testID={`release-${id}`}
                      onPress={() =>
                        nav.open({
                          kind: "review",
                          action: "cancel",
                          reservationId: id,
                          listId: wishlist.id,
                          wishId: wish.id,
                        })
                      }
                    />
                  )}
                </Panel>
              ),
            )}
            {page(data)}
          </>
        );
      case "list": {
        const { list } = data;
        const mine = username && username === list.ownerUsername;
        const heart = favorite && list.favorite !== undefined && (
          <FavoriteButton
            send={favorite}
            recheck={recheck}
            record={list}
            input={{ kind: "list", targetId: list.id, saved: list.favorite }}
          />
        );
        const publicView =
          list.access === "PUBLIC" &&
          !ownerMode &&
          (!list.canManage || (target.kind === "list" && !!target.from));
        const grid = (items: Wish[]) => (
          <Grid tiles>
            {items.map((wish) => (
              <Card
                tile
                id={wish.id}
                quickActions={
                  quickActions
                    ? (phase) => quickActions(list.id, wish.id, phase)
                    : undefined
                }
                key={wish.id}
                name={wish.title}
                hidden={wish.management?.hidden}
                fulfilled={wish.management?.fulfilled}
                info={price(wish)}
                media={picture(wish.image, "wishTile")}
                status={
                  wish.reservation.state === "available" ||
                  wish.reservation.state === "disabled"
                    ? undefined
                    : status(wish.reservation.state)
                }
                onPress={() =>
                  nav.open({
                    kind: "wish",
                    listId: list.id,
                    wishId: wish.id,
                    from:
                      !wish.management && target.kind === "list"
                        ? target.from
                        : undefined,
                  })
                }
              />
            ))}
          </Grid>
        );
        const settings =
          list.canManage && !ownerMode && edit ? (
            <Button
              compact
              label={t("List settings")}
              icon="gearshape"
              testID="list-settings"
              onPress={() => edit({ kind: "settings", listId: list.id })}
            />
          ) : undefined;
        const sharing =
          settings && edit ? (
            <Row>
              {settings}
              <Button
                compact
                label={tr("Share & access", "Jako ja pääsy")}
                testID="share-access"
                icon="square.and.arrow.up"
                onPress={() => edit({ kind: "sharing", listId: list.id })}
              />
            </Row>
          ) : (
            <ShareRecord
              origin={origin}
              locale={locale}
              hidden={list.access === "HIDDEN"}
              target={{ kind: "list", listId: list.id, page: 1 }}
            />
          );
        const cover = picture(list.image);
        return (
          <>
            {report ? (
              <Row>
                <View style={styles.copy}>{heading(list.title)}</View>
                {!publicView && heart}
                <ReportMenu
                  send={report}
                  refresh={refresh}
                  kind="list"
                  targetId={list.id}
                  title={list.title}
                  imageId={list.image?.id}
                  thumbnail={picture(list.image, "report")}
                />
              </Row>
            ) : (
              heading(list.title)
            )}
            <ThemeBanner theme={list.theme} />
            {publicView && cover}
            {list.canManage && edit && (!ownerMode || list.canAddOwnerWish) && (
              <Button
                kind="primary"
                label={t("Add wish")}
                icon="plus"
                testID="add-wish"
                onPress={() => edit({ kind: "wish", listId: list.id })}
              />
            )}
            {publicView ? (
              <>
                <View style={styles.split}>
                  <View style={styles.copy}>
                    {list.curated ? (
                      <Label kind="bold">
                        {tr("Picked by Wishlist", "Wishlistin valinnat")}
                      </Label>
                    ) : list.owner ? (
                      <Byline
                        owner={list.owner}
                        controller={controller}
                        nav={nav}
                      />
                    ) : null}
                  </View>
                  {heart}
                </View>
                {list.description && body(list.description)}
                <ListCounts list={list} />
              </>
            ) : (
              <>
                <View style={compact ? { gap: 8 } : styles.split}>
                  {cover}
                  <View style={compact ? { gap: 5 } : styles.copy}>
                    <Label kind="bold">
                      {mine
                        ? t("Your list")
                        : list.ownerUsername
                          ? `@${list.ownerUsername}`
                          : "Wishlist"}
                    </Label>
                    {note(
                      `${access(list)} · ${list.reservationsEnabled && list.access !== "HIDDEN" ? t("Reservations enabled") : tr("Reservations off", "Varaukset pois")}`,
                    )}
                    {!ownerMode && (
                      <ListCounts list={list} showStatus={false} />
                    )}
                  </View>
                </View>
                {list.description && body(list.description)}
              </>
            )}
            {!ownerMode && !publicView && sharing}
            {!ownerMode && target.kind === "list" && (
              <WishFilters target={target} change={nav.show} />
            )}
            {!!data.collection.items.length && (
              <Label kind="title">
                {publicView ? t("Wishes") : t("Current wishes")}
              </Label>
            )}
            {grid(data.collection.items)}
            {page(data)}
            {!ownerMode &&
              target.kind === "list" &&
              list.canManage &&
              !target.onlyReserved &&
              !!data.fulfilledCount && (
                <>
                  <Button
                    testID="fulfilled-wishes"
                    label={
                      target.fulfilledPage
                        ? tr(
                            `Hide fulfilled wishes (${data.fulfilledCount})`,
                            `Piilota toteutuneet toiveet (${data.fulfilledCount})`,
                          )
                        : tr(
                            `Show fulfilled wishes (${data.fulfilledCount})`,
                            `Näytä toteutuneet toiveet (${data.fulfilledCount})`,
                          )
                    }
                    onPress={() =>
                      nav.show({
                        ...target,
                        fulfilledPage: target.fulfilledPage ? undefined : 1,
                      })
                    }
                  />
                  {data.fulfilled && (
                    <>
                      {grid(data.fulfilled.items)}
                      <Pagination
                        page={data.fulfilled.page}
                        totalPages={data.fulfilled.totalPages}
                        go={(fulfilledPage) =>
                          nav.show({ ...target, fulfilledPage })
                        }
                      />
                    </>
                  )}
                </>
              )}
            {publicView && sharing}
            {leave && list.membershipId && (
              <LeaveList
                leave={leave}
                membershipId={list.membershipId}
                access={list.access}
                canManage={list.canManage}
                title={list.title}
              />
            )}
          </>
        );
      }
      case "wish": {
        const { wish } = data;
        const { reservation: booking, externalUrl: productUrl } = wish;
        const mine = booking.state === "mine" || booking.state === "group";
        const info = price(wish);
        const manage = (mode: WishTarget["mode"]) =>
          edit?.({
            kind: "manageWish",
            mode,
            listId: wish.wishlist.id,
            wishId: wish.id,
          });
        return (
          <>
            {report ? (
              <Row>
                <View style={styles.copy}>{heading(wish.title)}</View>
                {favorite && wish.favorite !== undefined && (
                  <FavoriteButton
                    send={favorite}
                    recheck={recheck}
                    record={wish}
                    input={{
                      kind: "wish",
                      targetId: wish.id,
                      listId: wish.wishlist.id,
                      saved: wish.favorite,
                    }}
                  />
                )}
                <ReportMenu
                  send={report}
                  refresh={refresh}
                  kind="wish"
                  targetId={wish.id}
                  title={wish.title}
                  imageId={wish.image?.id}
                  thumbnail={picture(wish.image, "report")}
                />
              </Row>
            ) : (
              heading(wish.title)
            )}
            {mine && <Notice>{status(booking.state)}</Notice>}
            {picture(wish.image, "wish")}
            {(wish.management?.hidden ||
              wish.management?.fulfilled ||
              booking.state === "reserved") && (
              <Row>
                {wish.management?.hidden && (
                  <StatusBadge label={t("Hidden")} kind="hidden" />
                )}
                {wish.management?.fulfilled && (
                  <StatusBadge label={t("Fulfilled")} kind="fulfilled" />
                )}
                {booking.state === "reserved" && (
                  <StatusBadge label={status(booking.state)} kind="reserved" />
                )}
              </Row>
            )}
            {(!!info || (!mine && booking.state !== "reserved")) && (
              <Row>
                {!!info && (
                  <Label kind="bold" spokenLabel={spokenWishInfo(info, tr)}>
                    {info}
                  </Label>
                )}
                {!mine &&
                  booking.state !== "reserved" &&
                  note(status(booking.state))}
              </Row>
            )}
            {wish.description && body(wish.description)}
            {data.wishOnly ? (
              note(wish.wishlist.title)
            ) : (
              <Row>
                <Button
                  compact
                  kind="plain"
                  icon="list.bullet"
                  label={wish.wishlist.title}
                  spokenLabel={tr(
                    `Open list · ${wish.wishlist.title}`,
                    `Avaa lista · ${wish.wishlist.title}`,
                  )}
                  onPress={() =>
                    nav.open({
                      kind: "list",
                      listId: wish.wishlist.id,
                      page: 1,
                      from: target.kind === "wish" ? target.from : undefined,
                    })
                  }
                />
                {wish.owner && (
                  <Byline
                    compact
                    owner={wish.owner}
                    nav={nav}
                    controller={controller}
                  />
                )}
              </Row>
            )}
            {productUrl && (
              <Button
                icon="link"
                label={`${tr("View product", "Katso tuote")} · ${new URL(productUrl).host}`}
                onPress={() => {
                  setLinkFailed(false);
                  void Linking.openURL(productUrl).catch(() =>
                    setLinkFailed(true),
                  );
                }}
              />
            )}
            {linkFailed && (
              <Label kind="error">
                {tr("Couldn’t open the link.", "Linkkiä ei voitu avata.")}
              </Label>
            )}
            {!ownerMode &&
              !data.wishOnly &&
              !data.hiddenList &&
              !wish.management?.hidden && (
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
            {managing && reservationAction()}
            {managing && booking.state === "reserved" && (
              <Button
                kind="danger"
                label={t("Revoke reservation")}
                disabled={disabled}
                icon="bookmark.slash"
                testID="revoke-reservation"
                onPress={() =>
                  nav.open({
                    kind: "review",
                    action: "revoke",
                    reservationId: booking.reservationId,
                    listId: wish.wishlist.id,
                    wishId: wish.id,
                  })
                }
              />
            )}
            {!ownerMode && username && booking.state === "available" && (
              <Button
                testID="reserve-together"
                icon="person.2"
                label={t("Reserve with others")}
                disabled={disabled}
                onPress={() =>
                  nav.open({
                    kind: "review",
                    action: "reserve",
                    together: true,
                    listId: wish.wishlist.id,
                    wishId: wish.id,
                  })
                }
              />
            )}
            {!ownerMode && booking.state === "mine" && (
              <>
                <Button
                  icon="person.2"
                  testID="convert-group"
                  label={t("Start group reservation")}
                  disabled={disabled}
                  onPress={() =>
                    nav.open({
                      kind: "review",
                      action: "convert",
                      reservationId: booking.reservationId,
                      listId: wish.wishlist.id,
                      wishId: wish.id,
                    })
                  }
                />
                <Button
                  icon="info.circle"
                  label={tr("Who sees what?", "Mitä muut näkevät?")}
                  onPress={() =>
                    nav.open({
                      kind: "review",
                      action: "privacy",
                      reservationId: booking.reservationId,
                      listId: wish.wishlist.id,
                      wishId: wish.id,
                    })
                  }
                />
                <Button
                  kind="danger"
                  label={t("Cancel reservation")}
                  disabled={disabled}
                  icon="bookmark.slash"
                  testID="cancel-reservation"
                  onPress={() =>
                    nav.open({
                      kind: "review",
                      action: "cancel",
                      reservationId: booking.reservationId,
                      listId: wish.wishlist.id,
                      wishId: wish.id,
                    })
                  }
                />
              </>
            )}
            {managing && wish.management && (
              <>
                <Button
                  testID="fulfill-wish"
                  icon={
                    wish.management.fulfilled
                      ? "arrow.counterclockwise"
                      : "checkmark.circle"
                  }
                  label={
                    wish.management.fulfilled
                      ? t("Reopen wish")
                      : t("Mark as fulfilled")
                  }
                  onPress={() =>
                    manage(wish.management?.fulfilled ? "reopen" : "fulfill")
                  }
                />
                <Button
                  testID="hide-wish"
                  icon={wish.management.hidden ? "eye" : "eye.slash"}
                  label={
                    wish.management.hidden
                      ? tr("Show wish", "Näytä toive")
                      : tr("Hide wish", "Piilota toive")
                  }
                  onPress={() =>
                    manage(wish.management?.hidden ? "unhide" : "hide")
                  }
                />
              </>
            )}
            {copy && !data.wishOnly && (
              <>
                <Button
                  icon="doc.on.doc"
                  testID="copy-wish"
                  label={t("Copy wish to a list")}
                  onPress={() => manage("copy")}
                />
                {managing && (
                  <Button
                    testID="move-wish"
                    icon="arrow.right.arrow.left"
                    label={t("Move wish")}
                    onPress={() => manage("move")}
                  />
                )}
              </>
            )}
            {managing && (
              <Button
                kind="danger"
                icon="trash"
                testID="delete-wish"
                label={t("Delete wish")}
                onPress={() => manage("delete")}
              />
            )}
          </>
        );
      }
    }
  }
  // A preview becomes the active grid in place. Keep the element tree
  // identical on release, including the test footer and photo views.
  function results(
    destination: Destination,
    response: typeof result,
    preview = false,
  ) {
    const collection =
      destination.kind === "browse" || destination.kind === "favorites";
    if (collection && (destination.q?.length ?? 0) > 120) return null;
    const value =
      response ??
      (collection && (preview || switchingCategory)
        ? emptyFavorite(destination, counts)
        : undefined);
    const body = (
      <>
        {pendingOwnRows ? (
          <>
            {listCards(pendingOwnRows)}
            <LoadingRecords target={target} />
          </>
        ) : !value ? (
          <LoadingRecords
            target={destination}
            preview={preview}
            category={preview || switchingCategory}
            immediate={enteringTab}
          />
        ) : typeof value === "string" ? (
          <>
            <Text
              accessibilityRole="alert"
              style={[styles.text, styles.body, { color: c.ink }]}
            >
              {value === "missing"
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
              value === "missing" &&
              action(accessLabel, nav.account)}
          </>
        ) : (
          content(value, destination)
        )}
        {inline && reservation}
        {(ownerMode || origin !== liveWebsite) &&
          (value || !!pendingOwnRows?.length) &&
          (!nav.back || ownerMode) && (
            <Row>
              {!nav.back && username && note(`@${username}`)}
              {note(
                ownerMode === "create"
                  ? tr("Private lists only", "Vain yksityiset listat")
                  : ownerMode
                    ? tr("Read only", "Vain luku")
                    : tr("Test data", "Testitiedot"),
              )}
            </Row>
          )}
      </>
    );
    return collection ? (
      <View style={{ gap: styles.content.gap }}>{body}</View>
    ) : (
      body
    );
  }
  return (
    <FocusContext.Provider
      value={{
        origin: originControl,
        target: focus,
        remember: (id) => nav.origins.set(target, id),
      }}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: c.paper,
          paddingTop: insets.top,
          paddingLeft: insets.left,
          paddingRight: insets.right,
          paddingBottom: username ? 0 : insets.bottom,
        }}
      >
        {quickActions && copy && (
          <WishActions
            ref={quick}
            {...{ nav, locale, controller, copy, favorite, recheck }}
          />
        )}
        <StatusBar style={theme === "dark" ? "light" : "dark"} />
        <View style={styles.header}>
          {nav.back ? (
            <Button
              navigation
              compact
              kind="plain"
              icon="chevron.left"
              label={tr("Back", "Takaisin")}
              onPress={nav.back}
            />
          ) : (
            <Pressable
              style={{ minHeight: 44, justifyContent: "center" }}
              accessibilityRole="button"
              accessibilityLabel={`Wishlist · ${t("Welcome")}`}
              onPress={nav.home}
            >
              <Image
                source={logo ?? logos[theme]}
                accessible={false}
                style={{
                  width: width < 360 ? 104 : 121,
                  // Match the exact SVG canvas even on the first native frame.
                  aspectRatio: 720 / 130,
                }}
                contentFit="cover"
              />
            </Pressable>
          )}
          <Row>
            <Button
              navigation
              compact
              kind="plain"
              label={username ? t("Account") : accessLabel}
              leading={accountAvatar}
              onPress={nav.account}
            />
            {screenReader && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={tr("Refresh", "Päivitä")}
                onPress={() => {
                  pull();
                }}
                style={({ pressed }) => ({
                  padding: 10,
                  minWidth: 44,
                  minHeight: 44,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <SymbolView
                  name="arrow.clockwise"
                  size={24}
                  tintColor={c.ink}
                />
              </Pressable>
            )}
          </Row>
        </View>
        <ScrollView
          directionalLockEnabled
          scrollIndicatorInsets={{ bottom: bottomBar }}
          refreshControl={
            <RefreshControl
              refreshing={pulling}
              onRefresh={pull}
              tintColor={c.ink}
            />
          }
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          automaticallyAdjustKeyboardInsets
          key={
            initialOffset &&
            (target !== initialTarget || typeof result === "object")
              ? "restored"
              : "top"
          }
          contentOffset={
            target === initialTarget && typeof result === "object"
              ? initialOffset
              : undefined
          }
          scrollEventThrottle={100}
          onScroll={(event) => {
            if (typeof result === "object")
              nav.offsets.set(
                target,
                Math.max(0, event.nativeEvent.contentOffset.y),
              );
          }}
          onContentSizeChange={() => {
            if (!restored.current && typeof result === "object") {
              restored.current = true;
              if (originControl) {
                void AccessibilityInfo.isScreenReaderEnabled().then(
                  (enabled) => {
                    if (enabled && focus.current)
                      AccessibilityInfo.sendAccessibilityEvent(
                        focus.current,
                        "focus",
                      );
                  },
                );
              }
            }
          }}
          contentContainerStyle={[
            styles.content,
            target.kind === "browse" || target.kind === "favorites"
              ? {
                  flexGrow: 1,
                  paddingBottom: bottomBar,
                }
              : bottomBar > 0 && { paddingBottom: bottomBar + 24 },
          ]}
        >
          {target.kind === "lists" && (
            <>
              <Row>
                <View style={{ flexShrink: 1 }}>{heading(t("My lists"))}</View>
                {edit && (
                  <Button
                    label={t("Create list")}
                    compact
                    kind="primary"
                    icon="plus"
                    testID="create-list"
                    onPress={() => edit({ kind: "list" })}
                  />
                )}
              </Row>
              {!ownerMode && (
                <Toggle
                  label={t("Include shared lists")}
                  value={!!target.shared}
                  onChange={nav.rememberShared}
                />
              )}
            </>
          )}
          {target.kind === "reservations" && heading(t("My reservations"))}
          {target.kind === "reservations" && groupInbox && edit && (
            <GroupInvitations load={groupInbox} open={edit} />
          )}
          {target.kind === "browse" || target.kind === "favorites" ? (
            <SwipePages
              reduceMotion={reduceMotion}
              header={
                <CollectionHeader
                  choose={swipe.choose}
                  counts={counts}
                  controller={controller}
                  target={target}
                  nav={nav}
                  data={
                    typeof result === "object" && result.kind === "collection"
                      ? result.collection
                      : undefined
                  }
                />
              }
              items={categories}
              approach={swipe.approach}
              adjacent={
                swipe.preview
                  ? categories.indexOf(swipe.preview.target.view!)
                  : undefined
              }
              selected={
                typeof result === "object" && result.kind === "collection"
                  ? result.collection.view
                  : (target.view ??
                    (target.kind === "browse" ? "lists" : undefined))
              }
              choose={swipe.choose}
            >
              <PageTransition
                preview={
                  swipe.preview &&
                  results(swipe.preview.target, swipe.preview.data, true)
                }
                enabled={(target.q?.length ?? 0) <= 120}
              >
                {results(target, result)}
              </PageTransition>
            </SwipePages>
          ) : (
            results(target, result)
          )}
        </ScrollView>
        {!inline && reservation && (
          <View style={[styles.action, { borderColor: c.border }]}>
            {reservation}
          </View>
        )}
      </View>
    </FocusContext.Provider>
  );
}
