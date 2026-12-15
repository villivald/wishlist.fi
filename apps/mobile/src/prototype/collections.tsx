import { covers } from "./themes";
import { Image } from "expo-image";
import { useState, type ReactNode } from "react";
import {
  Alert,
  Image as NativeImage,
  Linking,
  Pressable,
  View,
  useWindowDimensions,
} from "react-native";
import { homeExamples } from "@/components/home/home-examples";
import { formatWishPrice, parsePriceMinor } from "@/features/wish/utils/money";
import { audience, listTitle, spokenWishInfo } from "./library";
import { Editor, photoSource } from "./editor";
import {
  canRead,
  productLink,
  initialDraft,
  saveOnce,
  type Wish,
} from "./model";
import {
  Avatar,
  art,
  Button,
  Row,
  Icon,
  Label,
  Notice,
  Panel,
  Screen,
  styles,
  Toggle,
  useTrigger,
  useDemo,
} from "./ui";

export function Card({
  name,
  info,
  status,
  source,
  onPress,
  tile = false,
  tone = 0,
  person = false,
}: {
  name: string;
  info: string;
  status?: string;
  source?: number | { uri?: string };
  onPress: () => void;
  tile?: boolean;
  tone?: number;
  person?: boolean;
}) {
  const { c, t, tr } = useDemo();
  const { width, fontScale } = useWindowDimensions();
  const trigger = useTrigger(name, onPress);
  const wide = tile || width / fontScale < 290;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLanguage={t.locale}
      accessibilityLabel={[name, spokenWishInfo(info, tr), status]
        .filter(Boolean)
        .join(", ")}
      {...trigger}
      style={({ pressed }) => [
        styles.panel,
        !wide && styles.split,
        {
          padding: 11,
          opacity: pressed ? 0.65 : 1,
          backgroundColor: tile ? c.tones[tone % 3] : c.surface,
          borderColor: c.border,
        },
        person && { width: "100%" },
        tile && { width: width / fontScale < 335 ? "100%" : "48%" },
      ]}
    >
      {source ? (
        <Image
          source={source}
          accessible={false}
          style={wide ? styles.hero : styles.thumb}
        />
      ) : person ? (
        <Avatar name={name} tone={tone} />
      ) : (
        <Icon name="gift" size={32} />
      )}
      <View style={wide ? { gap: 6 } : styles.copy}>
        <Label kind="title">{name}</Label>
        {!!info && <Label kind="note">{info}</Label>}
        {status && (
          <View
            style={{
              alignSelf: "flex-start",
              borderRadius: 10,
              paddingHorizontal: 7,
              paddingVertical: 4,
              backgroundColor: c.surface,
            }}
          >
            <Label kind="note">{status}</Label>
          </View>
        )}
      </View>
      {!wide && <Icon name="chevron.right" color={c.muted} size={14} />}
    </Pressable>
  );
}
export function useSamples() {
  const { s, t, tr } = useDemo();
  const examples: Wish[] = homeExamples.map((item, index) => ({
    id: -index - 1,
    list: "",
    title: t(item.title),
    description: t(item.note),
    externalUrl: "",
    priority: ["5", "3", "4"][index],
    price: index === 0 ? "0" : "",
    currency: "EUR",
    photo: { source: (["book", "coffee", "tulips"] as const)[index], alt: "" },
    hidden: false,
  }));
  const sample = (
    id: number,
    list: string,
    title: string,
    source: "coffee" | "book" | "tulips",
    price: string,
  ): Wish => ({
    ...initialDraft,
    id,
    list,
    title,
    price,
    photo: { source, alt: "" },
  });
  examples.push(
    sample(
      -4,
      "party",
      tr("Matching cups", "Samanlaiset kupit"),
      "coffee",
      "28",
    ),
    sample(-5, "party", tr("Fresh flowers", "Tuoreita kukkia"), "tulips", "12"),
    sample(-6, "winter", tr("A favourite story", "Lempitarina"), "book", "9"),
  );
  const all = [
    ...s.wishes,
    ...examples.filter(
      (example) =>
        !s.removed.includes(example.id) &&
        !s.wishes.some((w) => w.id === example.id),
    ),
  ];
  const meta = (w: Wish) =>
    [
      s.fulfilled.includes(w.id) ? tr("Fulfilled", "Toteutunut") : "",
      w.hidden ? t("Hidden") : "",
      w.priority ? `★ ${w.priority}/5` : "",
      w.price ? formatWishPrice(parsePriceMinor(w.price), w.currency, t) : "",
    ]
      .filter(Boolean)
      .join(" · ");
  return {
    all,
    meta,

    sharedName: tr("Birthday wishes", "Syntymäpäivätoiveet"),
  };
}
export function Grid({ children }: { children: ReactNode }) {
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        justifyContent: "space-between",
        rowGap: 12,
      }}
    >
      {children}
    </View>
  );
}

export function WishPhoto({
  source,
  label,
}: {
  source: number | { uri?: string };
  label: string;
}) {
  const { height, width } = useWindowDimensions();
  const { tr } = useDemo();
  const [full, expand] = useState(false);
  const asset =
    typeof source === "number" ? NativeImage.resolveAssetSource(source) : null;
  const ratio = asset?.width && asset.height ? asset.width / asset.height : 1;
  const size = Math.min(
    588,
    width - 32,
    (full ? height * 0.68 : height * 0.3) * ratio,
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: full }}
      accessibilityLabel={label}
      accessibilityHint={
        full
          ? tr("Shrink photo", "Pienennä kuva")
          : tr("Enlarge photo", "Suurenna kuva")
      }
      style={{ alignSelf: "center" }}
      onPress={() => expand(!full)}
    >
      <Image
        source={source}
        accessible={false}
        contentFit="contain"
        style={{ width: size, height: size / ratio, borderRadius: 16 }}
      />
    </Pressable>
  );
}
export function Collections() {
  const [showDone, setShowDone] = useState(false);
  const { s, set, page, t, tr, go } = useDemo();
  const { all, meta, sharedName } = useSamples();
  const wish = all.find((w) => w.id === s.selected);
  const list = s.owned.find((item) => item.id === s.listName);
  const count = (id: string) => {
    const n = all.filter((w) => w.list === id).length;
    return n === 1
      ? tr("1 wish", "1 toive")
      : tr(`${n} wishes`, `${n} toivetta`);
  };
  if (page === "mine")
    return (
      <Screen
        title={t("My lists")}
        trailing={
          <Button
            compact
            kind="primary"
            icon="plus"
            label={t("Create list")}
            onPress={() => go("create")}
          />
        }
      >
        <Toggle
          label={tr("Show lists shared with me", "Näytä minulle jaetut listat")}
          value={s.includeShared}
          onChange={(includeShared) =>
            set((old) => ({ ...old, includeShared }))
          }
        />
        {s.owned.map((item) => (
          <Card
            key={item.id}
            name={listTitle(item, tr)}
            info={`${t("Your list")} · ${audience(item.visibility, tr)} · ${count(item.id)}`}
            source={item.cover ? { uri: item.cover } : covers[item.theme]}
            onPress={() => go("list", { listName: item.id })}
          />
        ))}
        {!s.owned.length && (
          <Panel tone={0}>
            <Label>
              {tr(
                "Start with a list for a special day or everyday ideas.",
                "Luo lista juhlapäivää tai arjen ideoita varten.",
              )}
            </Label>
          </Panel>
        )}
        {s.includeShared &&
          (s.invite.status === "joined" ? (
            <Card
              name={canRead(s.invite) ? sharedName : t("Hidden list")}
              source={canRead(s.invite) ? art.party : undefined}
              info={`@mika · ${s.invite.role === "admin" ? t("Admin") : t("Member")}`}
              onPress={() => go(canRead(s.invite) ? "shared" : "joined")}
            />
          ) : (
            <Label kind="note">
              {tr("No shared lists yet.", "Ei vielä jaettuja listoja.")}
            </Label>
          ))}
        {(s.invite.status === "draft" || s.invite.status === "sent") && (
          <Button
            kind="row"
            icon="envelope"
            label={tr("List invitation from Mika", "Listakutsu Mikalta")}
            onPress={() =>
              go("invitation", { invite: { ...s.invite, status: "sent" } })
            }
          />
        )}
      </Screen>
    );
  if (!list) return null;
  const name = listTitle(list, tr);
  const items = all.filter((w) => w.list === s.listName);
  if (page === "list")
    return (
      <Screen title={name}>
        {s.notice === "created" && <Notice>{t("List created.")}</Notice>}
        <Button
          kind="primary"
          icon="plus"
          label={t("Add wish")}
          onPress={() => go("editor", { selected: 0 })}
        />
        <View style={styles.split}>
          <Image
            source={list.cover ? { uri: list.cover } : covers[list.theme]}
            style={styles.thumb}
            accessible={!!list.alt}
            accessibilityLabel={list.alt}
          />
          <View style={styles.copy}>
            <Label kind="bold">{t("Your list")}</Label>
            <Label kind="note">
              {audience(list.visibility, tr)} ·{" "}
              {list.enabled && list.visibility !== "hidden"
                ? t("Reservations enabled")
                : tr("Reservations off", "Varaukset pois")}
            </Label>
          </View>
        </View>
        {!!list.description && <Label>{list.description}</Label>}
        <Row>
          <Button
            compact
            label={t("List settings")}
            icon="gearshape"
            onPress={() => go("settings")}
          />
          <Button
            compact
            icon="square.and.arrow.up"
            label={tr("Share & access", "Jako ja pääsy")}
            onPress={() => go("share")}
          />
        </Row>
        {!items.length && (
          <Label>
            {tr(
              "Add your first wish above. A title is enough.",
              "Lisää ensimmäinen toiveesi yllä. Pelkkä nimi riittää.",
            )}
          </Label>
        )}
        {[false, true].map((done) => {
          const section = items.filter(
            (w) => s.fulfilled.includes(w.id) === done,
          );
          return section.length ? (
            <View key={String(done)} style={{ gap: 12 }}>
              {done ? (
                <Button
                  icon={showDone ? "chevron.up" : "chevron.down"}
                  label={
                    showDone
                      ? tr(
                          `Hide fulfilled wishes (${section.length})`,
                          `Piilota toteutuneet toiveet (${section.length})`,
                        )
                      : tr(
                          `Show fulfilled wishes (${section.length})`,
                          `Näytä toteutuneet toiveet (${section.length})`,
                        )
                  }
                  onPress={() => setShowDone(!showDone)}
                />
              ) : (
                <Label kind="title">{t("Current wishes")}</Label>
              )}
              {(!done || showDone) && (
                <Grid>
                  {section.map((w, index) => (
                    <Card
                      key={w.id}
                      name={w.title}
                      source={w.photo && photoSource(w.photo)}
                      info={meta(w)}
                      tile
                      tone={index}
                      onPress={() => go("wish", { selected: w.id })}
                    />
                  ))}
                </Grid>
              )}
            </View>
          ) : null;
        })}
      </Screen>
    );
  if (page === "move" && wish)
    return (
      <Screen title={t("Move wish")}>
        <Label>{wish.title}</Label>
        {s.owned.length === 1 && (
          <Label>
            {tr("Create a second list first.", "Luo ensin toinen lista.")}
          </Label>
        )}
        {s.owned
          .filter((item) => item.id !== list.id)
          .map((item) => (
            <Button
              kind="row"
              key={item.id}
              label={listTitle(item, tr)}
              onPress={() =>
                Alert.alert(
                  listTitle(item, tr),
                  audience(item.visibility, tr),
                  [
                    { text: t("Cancel"), style: "cancel" },
                    {
                      text: t("Move wish"),
                      onPress: () =>
                        set((old) => ({
                          ...old,
                          listName: item.id,
                          wishes: saveOnce(old.wishes, {
                            ...wish,
                            list: item.id,
                          }),
                          stacks: { ...old.stacks, mine: ["mine", "list"] },
                        })),
                    },
                  ],
                )
              }
            />
          ))}
      </Screen>
    );
  if (page === "editor") return <Editor original={wish} />;
  if (!wish) return null;
  const link = productLink(wish.externalUrl);
  if (page === "shop")
    return (
      <Screen title={tr("Shop preview", "Kaupan esikatselu")}>
        <Label>{wish.title}</Label>
        <Label kind="note">{wish.externalUrl}</Label>
        <Label>
          {tr(
            "This example address has no shop. Save a real product link to open it in your browser.",
            "Esimerkkiosoite ei johda kauppaan. Tallenna oikea tuotelinkki, niin voit avata sen selaimessa.",
          )}
        </Label>
      </Screen>
    );
  return (
    <Screen
      title={wish.title}
      action={
        <Button
          kind="primary"
          label={t("Edit wish")}
          icon="pencil"
          onPress={() => go("editor")}
        />
      }
    >
      {s.notice === "saved" && (
        <Notice>{tr("Wish saved.", "Toive tallennettu.")}</Notice>
      )}
      {s.notice === "copied" && (
        <Notice>{tr("Wish copied.", "Toive kopioitu.")}</Notice>
      )}
      {wish.photo && (
        <WishPhoto
          label={wish.photo.alt || wish.title}
          source={photoSource(wish.photo)}
        />
      )}
      {!!meta(wish) && (
        <Label kind="bold" spokenLabel={spokenWishInfo(meta(wish), tr)}>
          {meta(wish)}
        </Label>
      )}
      {!!wish.description && <Label>{wish.description}</Label>}
      <Label kind="note">{name}</Label>
      {link && (
        <Button
          icon="link"
          label={`${tr("View product", "Katso tuote")} · ${link.host}`}
          onPress={() => {
            if (link.sample) return go("shop");
            void Linking.openURL(link.href).catch(() =>
              Alert.alert(
                tr("Couldn’t open this link.", "Linkkiä ei voitu avata."),
              ),
            );
          }}
        />
      )}
      {list.visibility !== "hidden" && !wish.hidden && (
        <Button
          icon="square.and.arrow.up"
          label={tr("Share wish", "Jaa toive")}
          onPress={() => go("shareWish")}
        />
      )}
      <Button
        label={
          s.fulfilled.includes(wish.id)
            ? t("Reopen wish")
            : t("Mark as fulfilled")
        }
        onPress={() =>
          set((old) => ({
            ...old,
            fulfilled: old.fulfilled.includes(wish.id)
              ? old.fulfilled.filter((id) => id !== wish.id)
              : [...old.fulfilled, wish.id],
          }))
        }
      />
      <Row>
        <Button
          compact
          icon="doc.on.doc"
          label={tr("Copy wish", "Kopioi toive")}
          onPress={() => go("copy")}
        />
        <Button
          compact
          icon="arrow.right"
          label={t("Move wish")}
          onPress={() => go("move")}
        />
      </Row>
      <Button
        label={t("Delete wish")}
        kind="danger"
        onPress={() =>
          Alert.alert(t("Delete wish?"), wish.title, [
            { text: t("Cancel"), style: "cancel" },
            {
              text: t("Delete wish"),
              style: "destructive",
              onPress: () =>
                go("back", {
                  removed: [...s.removed, wish.id],
                  wishes: s.wishes.filter((w) => w.id !== wish.id),
                  selected: 0,
                }),
            },
          ])
        }
      />
    </Screen>
  );
}
