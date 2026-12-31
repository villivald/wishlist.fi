import { previewSize } from "./card-photos";
import { cardPress, type HoldHandler } from "./card-hold";
import { ShareLinkRow } from "./share";
import { publicListsLink } from "./links";
import { FavoriteButton, type SendFavorite } from "./favorite";
import type { SendBlock } from "../auth/blocked-accounts";
import { ReportMenu, type SendReport } from "./report-menu";
import { Image } from "expo-image";
import { Pressable, View, useWindowDimensions } from "react-native";
import { useCardDisplay } from "../tab-transition";
import { Card, Grid, PremiumBadge } from "../cards";
import { PickRows, picksFit } from "../picks";
import { covers } from "../prototype/themes";
import {
  Avatar,
  Button,
  Label,
  Row,
  styles,
  useControls,
  useTrigger,
  art,
} from "../prototype/ui";
import { Picture, pickFrames, type Reader } from "./artwork";
import type { Content, Artwork } from "./load";
import { archivePrint } from "@/components/cards/wish-tones";
import type { Navigation } from "./navigation";

type Profile = Extract<Content, { kind: "person" }>["profile"];
type Owner = Pick<Profile, "username" | "name" | "image">;
type List = Profile["items"][number];
type Props = {
  controller: Reader;
  nav: Navigation;
  quickActions?: HoldHandler;
};
type Cover = {
  title: string;
  theme?: List["theme"];
  image: Artwork | null;
  previewImages?: Artwork[];
};

// Keep compact list choices recognisable without downloading a whole collage.
export function ListThumbnail({
  list,
  controller,
  size = "pick",
}: {
  list: Cover;
  controller: Reader;
  size?: keyof typeof pickFrames;
}) {
  const source = list.image ?? list.previewImages?.[0];
  return source ? (
    <Picture
      key={source.id}
      source={source}
      size={size}
      controller={controller}
    />
  ) : (
    <Image
      source={listPrint(list)}
      style={pickFrames[size]}
      accessible={false}
    />
  );
}

export function DiscoveryPicks({
  items,
  compact = false,
  quickActions,
  controller,
  nav,
}: Props & {
  compact?: boolean;
  items: (Cover & {
    id: string;
    description?: string | null;
  })[];
}) {
  const { width, fontScale } = useWindowDimensions();
  const size =
    compact && picksFit(width / fontScale, items.length)
      ? "compactPick"
      : "pick";
  return (
    <PickRows
      compact={compact}
      picks={items.map((item) => ({
        id: item.id,
        name: item.title,
        intro: item.description,
        media: (
          <ListThumbnail list={item} size={size} controller={controller} />
        ),
        ...cardPress(nav, quickActions, {
          kind: "list",
          listId: item.id,
          page: 1,
          from: "pick",
        }),
      }))}
    />
  );
}

function listPrint(list: { title: string; theme?: List["theme"] }) {
  return list.theme && list.theme !== "classic"
    ? covers[list.theme]
    : art[archivePrint("list", list.title)];
}

export function ListPreview({
  list,
  controller,
  small = false,
}: {
  list: Pick<List, "title" | "image" | "previewImages" | "theme">;
  controller: Reader;
  small?: boolean;
}) {
  const displayed = useCardDisplay(!list.image && !list.previewImages?.length);
  if (list.image)
    return (
      <Picture
        key={list.image.id}
        source={list.image}
        controller={controller}
        size={small ? "thumbnail" : "listTile"}
      />
    );
  const images = list.previewImages ?? [];
  if (!images.length)
    return (
      <Image
        source={listPrint(list)}
        onDisplay={displayed}
        onError={displayed}
        style={small ? styles.thumb : [styles.hero, { aspectRatio: 4 / 3 }]}
        accessible={false}
      />
    );
  const photo = (image: Artwork, index: number) => (
    <View key={image.id} style={{ flex: 1 }}>
      <Picture
        source={image}
        controller={controller}
        size={previewSize(small, images.length, index)}
      />
    </View>
  );
  return (
    <View
      style={{
        ...(small ? styles.thumb : { width: "100%", aspectRatio: 4 / 3 }),
        flexDirection: "row",
        overflow: "hidden",
        borderRadius: 14,
        gap: 2,
      }}
    >
      {photo(images[0], 0)}
      {images.length > 1 && (
        <View style={{ flex: images.length === 3 ? 0.65 : 1, gap: 2 }}>
          {images.slice(1).map((image, i) => photo(image, i + 1))}
        </View>
      )}
    </View>
  );
}

export function ListGallery({
  items,
  nav,
  controller,
  quickActions,
  source,
}: Props & { items: List[]; source: "browse" | "favorites" | "person" }) {
  return (
    <Grid tiles>
      {items.map((list, index) => {
        return (
          <Card
            tile
            key={list.id}
            id={list.id}
            name={list.title}
            tone={index}
            list={list}
            info=""
            byline={
              source !== "person" && list.ownerUsername
                ? `@${list.ownerUsername}`
                : undefined
            }
            {...cardPress(nav, quickActions, {
              kind: "list",
              listId: list.id,
              page: 1,
              from: source === "favorites" ? undefined : "browse",
            })}
            media={<ListPreview list={list} controller={controller} />}
          />
        );
      })}
    </Grid>
  );
}

function Portrait({
  owner,
  controller,
  size,
}: {
  owner: Owner;
  controller: Reader;
  size: number;
}) {
  return owner.image ? (
    <Picture
      key={owner.image.id}
      source={owner.image}
      size="avatar"
      avatarSize={size}
      controller={controller}
    />
  ) : (
    <Avatar name={owner.name || owner.username} size={size} />
  );
}

export function Byline({
  owner,
  controller,
  nav,
  compact = false,
}: Props & { owner: Owner; compact?: boolean }) {
  const { t } = useControls();
  const { width, fontScale } = useWindowDimensions();
  const handle = `@${owner.username}`;
  const trigger = useTrigger(`owner-${owner.username}`, () =>
    nav.open({ kind: "person", username: owner.username, page: 1 }),
  );
  return (
    <Pressable
      testID={`owner-${owner.username}`}
      accessibilityRole="button"
      accessibilityLabel={[owner.name, handle].filter(Boolean).join(", ")}
      accessibilityHint={
        t.locale === "fi" ? "Avaa julkinen profiili" : "Open public profile"
      }
      {...trigger}
      style={({ pressed }) => [
        {
          minHeight: 44,
          justifyContent: "center",
          maxWidth: "100%",
          opacity: pressed ? 0.6 : 1,
        },
        !compact && (width / fontScale < 290 ? { gap: 6 } : styles.split),
      ]}
    >
      {compact ? (
        <Label kind="note">{handle}</Label>
      ) : (
        <>
          <Portrait owner={owner} controller={controller} size={44} />
          <View style={width / fontScale < 290 ? { gap: 4 } : styles.copy}>
            <Label kind="bold">{owner.name || handle}</Label>
            {!!owner.name && <Label kind="note">{handle}</Label>}
          </View>
        </>
      )}
    </Pressable>
  );
}

export function PublicProfile({
  quickActions,
  origin,
  profile,
  favorite,
  recheck,
  refresh,
  report,
  block,
  controller,
  nav,
}: Props & {
  origin: string;
  profile: Profile;
  favorite?: SendFavorite;
  recheck: () => void;
  refresh: () => void;
  report?: SendReport;
  block?: SendBlock;
}) {
  const { t } = useControls();
  const fi = t.locale === "fi";
  const locale = fi ? "fi" : "en";
  return (
    <>
      <View style={styles.split}>
        <View style={styles.copy}>
          <Label kind="heading">{profile.name || `@${profile.username}`}</Label>
        </View>
        {favorite && profile.favorite !== undefined && profile.favoriteRef && (
          <FavoriteButton
            send={favorite}
            record={profile}
            recheck={recheck}
            input={{
              kind: "person",
              targetId: profile.username,
              profileRef: profile.favoriteRef,
              saved: profile.favorite,
            }}
          />
        )}
      </View>
      <Row>
        <Portrait owner={profile} controller={controller} size={60} />
        {profile.premiumBadge && <PremiumBadge />}
        {report && profile.reportRef && (
          <ReportMenu
            send={report}
            refresh={nav.back ?? refresh}
            kind="profile"
            username={profile.username}
            block={block}
            title={"@" + profile.username}
            targetId={profile.reportRef}
            imageId={profile.image?.id}
            thumbnail={
              profile.image && (
                <Picture
                  source={profile.image}
                  controller={controller}
                  size="report"
                />
              )
            }
          />
        )}
      </Row>
      {!!profile.name && <Label kind="note">@{profile.username}</Label>}
      {!!profile.description && <Label>{profile.description}</Label>}
      {quickActions && profile.items.length > 0 && (
        <ShareLinkRow
          kind="person"
          locale={locale}
          url={publicListsLink(origin, locale, profile.username)}
        />
      )}
      <Label kind="title">{t("Lists")}</Label>
      <ListGallery
        items={profile.items}
        controller={controller}
        nav={nav}
        quickActions={quickActions}
        source="person"
      />
      {!profile.items.length && <Label>{t("No results found")}</Label>}
      {(profile.page > 1 || profile.hasNextPage) && (
        <Row>
          {profile.page > 1 && (
            <Button
              compact
              label={fi ? "Edellinen" : "Previous"}
              onPress={() => nav.paginate(profile.page - 1)}
            />
          )}
          <Label kind="note">{profile.page}</Label>
          {profile.hasNextPage && (
            <Button
              compact
              label={fi ? "Seuraava" : "Next"}
              onPress={() => nav.paginate(profile.page + 1)}
            />
          )}
        </Row>
      )}
      <Button
        label={fi ? "Näytä omistajan toiveet" : "View owner’s wishes"}
        onPress={() =>
          nav.open({
            kind: "browse",
            owner: profile.username,
            page: 1,
            view: "wishes",
          })
        }
      />
    </>
  );
}
