import { Image } from "expo-image";
import { useState } from "react";
import { View, Pressable, useWindowDimensions } from "react-native";
import { homeExamples } from "@/components/home/home-examples";
import { Card, Grid } from "./collections";
import {
  catalog,
  initialFilters,
  favoriteCounts,
  defaultFavorite,
  listSummary,
  wishSummary,
  showPicks,
  results,
  selectItem,
  toggleId,
  type Filters,
  type Scope,
} from "./library";
import type { Category } from "./model";
import {
  art,
  Avatar,
  styles,
  Button,
  Choices,
  Field,
  Label,
  Panel,
  Screen,
  Toggle,
  useDemo,
} from "./ui";

export function useCatalog() {
  const { t, tr } = useDemo();
  return catalog(tr, t(homeExamples[2].title), t(homeExamples[2].note));
}
export function SaveToggle({ category }: { category: Category }) {
  const { s, set, tr } = useDemo();
  if (!s.signed) return null;
  const id = s.selection[s.tab][category];
  const saved = s.favorites[category].includes(id);
  return (
    <Button
      compact
      iconOnly
      kind={saved ? "primary" : "outline"}
      selected={saved}
      icon={saved ? "heart.fill" : "heart"}
      label={
        saved
          ? tr("Remove from favorites", "Poista suosikeista")
          : tr("Add to favorites", "Lisää suosikkeihin")
      }
      onPress={() =>
        set((old) => ({
          ...old,
          favorites: {
            ...old.favorites,
            [category]: toggleId(old.favorites[category], id),
          },
        }))
      }
    />
  );
}
export function Picks({ compact = false }: { compact?: boolean }) {
  const { s, tr, go, c } = useDemo();
  const { picks } = useCatalog();
  const { width, fontScale } = useWindowDimensions();
  const row = compact && width / fontScale >= 355;
  return (
    <View style={{ gap: 8 }}>
      <Label kind={compact ? "bold" : "title"}>
        {tr("Picked by Wishlist", "Wishlistin valinnat")}
      </Label>
      <View style={{ flexDirection: row ? "row" : "column", gap: 8 }}>
        {picks.map((pick, i) => (
          <Pressable
            accessibilityRole="button"
            key={pick.id}
            accessibilityLabel={
              compact ? pick.name : `${pick.name}, ${pick.intro}`
            }
            onPress={() => go("publicList", selectItem(s, "lists", pick.id))}
            style={({ pressed }) => [
              styles.split,
              {
                padding: compact ? 6 : 10,
                gap: 7,
                borderRadius: 13,
                minHeight: 44,
                backgroundColor: c.tones[i],
                opacity: pressed ? 0.65 : 1,
              },
              row && { flex: 1 },
            ]}
          >
            <Image
              source={art[pick.art]}
              accessible={false}
              style={{
                width: compact ? 32 : 62,
                aspectRatio: 1,
                borderRadius: 9,
              }}
            />
            <View style={styles.copy}>
              <Label kind={compact ? "bold" : "title"}>{pick.name}</Label>
              {!compact && <Label kind="note">{pick.intro}</Label>}
            </View>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
function FilterEditor({ scope }: { scope: Scope }) {
  const { t, tr, s, go } = useDemo();
  const data = useCatalog();
  const category =
    scope === "favorites" && !s.choseFavoriteCategory
      ? defaultFavorite(favoriteCounts(data, s))
      : s.categories[scope];
  const [draft, setDraft] = useState(s.filters[scope][category]);
  const [name, typeName] = useState("");
  const query = name.trim().toLocaleLowerCase(t.locale);
  const owners = query
    ? data.people
        .filter((p) =>
          `${p.name} @${p.id}`.toLocaleLowerCase(t.locale).includes(query),
        )
        .slice(0, 5)
    : [];
  const filters = {
    ...s.filters,
    [scope]: { ...s.filters[scope], [category]: draft },
  };
  const count = results(data, { ...s, filters }, scope, t.locale).length;
  return (
    <Screen
      title={t("Filters")}
      form
      action={
        <Button
          kind="primary"
          label={tr(`Show results (${count})`, `Näytä tulokset (${count})`)}
          onPress={() => go("back", { filters })}
        />
      }
    >
      <Label kind="bold">{t("Sort by")}</Label>
      <Choices<Filters["order"]>
        items={[
          ["recent", tr("Newest", "Uusimmat")],
          ["az", "A–Z"],
          ...(category === "wishes"
            ? [["price", tr("Price ↑", "Hinta ↑")] as const]
            : []),
        ]}
        selected={draft.order}
        choose={(order) => setDraft({ ...draft, order })}
      />
      {category !== "people" && (
        <>
          <Toggle
            label={tr("Available to reserve", "Varattavissa")}
            value={draft.available}
            onChange={(available) => setDraft({ ...draft, available })}
          />
          <Label kind="bold">{tr("List owner", "Listan omistaja")}</Label>
          {draft.owner ? (
            <Button
              icon="xmark"
              label={`@${draft.owner}`}
              spokenLabel={tr(
                `Remove @${draft.owner}`,
                `Poista @${draft.owner}`,
              )}
              onPress={() => setDraft({ ...draft, owner: "" })}
            />
          ) : (
            <>
              <Field
                label={tr("Find owner", "Etsi omistaja")}
                placeholder={tr("Name or @username", "Nimi tai @käyttäjänimi")}
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="search"
                value={name}
                onChangeText={typeName}
              />
              {query && !owners.length && (
                <Label kind="note">{tr("No matches.", "Ei osumia.")}</Label>
              )}
              {owners.map((p) => (
                <Button
                  kind="row"
                  key={p.id}
                  label={`${p.name} · @${p.id}`}
                  onPress={() => {
                    setDraft({ ...draft, owner: p.id });
                    typeName("");
                  }}
                />
              ))}
            </>
          )}
        </>
      )}
      <Button
        kind="plain"
        label={tr("Reset filters", "Nollaa suodattimet")}
        onPress={() => {
          typeName("");
          setDraft({ ...initialFilters(), query: draft.query });
        }}
      />
    </Screen>
  );
}
export function Discover() {
  const { s, set, page, t, tr, go } = useDemo();
  const data = useCatalog();
  const scope = s.tab === "favorites" ? "favorites" : "browse";
  const category =
    scope === "favorites" && !s.choseFavoriteCategory
      ? defaultFavorite(favoriteCounts(data, s))
      : s.categories[scope];
  const selected = s.selection[s.tab];
  const filters = s.filters[scope][category];
  const [reset, clearSearch] = useState(0);
  const activeFilters: [string, Partial<Filters>][] = [];
  if (filters.owner) activeFilters.push([`@${filters.owner}`, { owner: "" }]);
  if (filters.available)
    activeFilters.push([
      tr("Available to reserve", "Varattavissa"),
      { available: false },
    ]);
  if (filters.order !== "recent")
    activeFilters.push([
      filters.order === "az" ? "A–Z" : tr("Price ↑", "Hinta ↑"),
      { order: "recent" },
    ]);
  const filtered = activeFilters.length > 0;
  const open = (kind: Category, id: string) =>
    go(
      kind === "lists" ? "publicList" : kind === "wishes" ? "public" : "person",
      selectItem(s, kind, id),
    );
  const list = data.lists.find((l) => l.id === selected.lists) ?? data.lists[0];
  const person =
    data.people.find((p) => p.id === selected.people) ?? data.people[0];
  const update = (patch: Partial<Filters>) =>
    set((old) => ({
      ...old,
      filters: {
        ...old.filters,
        [scope]: {
          ...old.filters[scope],
          [category]: { ...filters, ...patch },
        },
      },
    }));
  const status = (id: string) =>
    s.signed && s.reserved.includes(id)
      ? s.groups[id]
        ? tr("Group reservation", "Ryhmävaraus")
        : t("Reserved by you")
      : undefined;
  const owner = data.people.find((p) => p.id === list.owner);
  if (page === "filters") return <FilterEditor scope={scope} />;
  if (page === "person")
    return (
      <Screen title={person.name} trailing={<SaveToggle category="people" />}>
        <Avatar name={person.name} size={60} />
        <Label kind="note">@{person.id}</Label>
        <Label>{person.bio}</Label>
        <Label kind="title">{t("Lists")}</Label>
        <Grid>
          {data.lists
            .filter((l) => l.owner === person.id)
            .map((l, i) => (
              <Card
                tile
                key={l.id}
                name={l.name}
                source={art[l.art]}
                info={listSummary(data, s, l.id, tr)}
                tone={i}
                onPress={() => open("lists", l.id)}
              />
            ))}
        </Grid>
      </Screen>
    );
  if (page === "publicList")
    return (
      <Screen title={list.name}>
        <View style={styles.split}>
          {owner ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${owner.name}, @${owner.id}`}
              style={[styles.split, { flex: 1 }]}
              onPress={() =>
                s.stacks[s.tab].at(-2) === "person"
                  ? go("back")
                  : open("people", owner.id)
              }
            >
              <Avatar name={owner.name} />
              <View style={styles.copy}>
                <Label kind="bold">{owner.name}</Label>
                <Label kind="note">@{owner.id}</Label>
              </View>
            </Pressable>
          ) : (
            <Label kind="bold">
              {tr("Picked by Wishlist", "Wishlistin valinnat")}
            </Label>
          )}
          <SaveToggle category="lists" />
        </View>
        {"description" in list && <Label>{list.description}</Label>}
        <Label kind="note">{listSummary(data, s, list.id, tr)}</Label>
        <Label kind="title">{t("Wishes")}</Label>
        <Grid>
          {data.wishes
            .filter((w) => w.list === list.id && !s.unavailable.includes(w.id))
            .map((w, i) => (
              <Card
                tile
                key={w.id}
                name={w.name}
                source={art[w.art]}
                info={wishSummary(w)}
                status={status(w.id)}
                tone={i}
                onPress={() => open("wishes", w.id)}
              />
            ))}
        </Grid>
      </Screen>
    );
  const found = results(data, s, scope, t.locale);
  const label =
    category === "people"
      ? t("Search people")
      : category === "lists"
        ? t("Search lists")
        : t("Search wishes");
  return (
    <Screen
      title={scope === "browse" ? t("Browse") : t("Favorites")}
      trailing={
        <Button
          compact
          icon="line.3.horizontal.decrease"
          label={
            filtered
              ? `${t("Filters")} (${activeFilters.length})`
              : t("Filters")
          }
          selected={filtered}
          onPress={() => go("filters")}
        />
      }
    >
      <Choices<Category>
        counts={scope === "favorites" ? favoriteCounts(data, s) : undefined}
        items={[
          ["lists", t("Lists")],
          ["wishes", t("Wishes")],
          ["people", t("People")],
        ]}
        selected={category}
        choose={(value) =>
          set((old) => ({
            ...old,
            choseFavoriteCategory:
              old.choseFavoriteCategory || scope === "favorites",
            categories: { ...old.categories, [scope]: value },
          }))
        }
      />
      <View style={{ gap: 6 }}>
        <Field
          key={`${category}-${reset}`}
          label={label}
          autoCapitalize="none"
          placeholder={
            category === "people"
              ? tr("Name or @username", "Nimi tai @käyttäjänimi")
              : category === "lists"
                ? tr("List title or @owner", "Listan nimi tai @omistaja")
                : tr("Wish, list or @owner", "Toive, lista tai @omistaja")
          }
          defaultValue={filters.query}
          returnKeyType="search"
          autoCorrect={false}
          clearButtonMode="while-editing"
          onChangeText={(query) => update({ query })}
        />
        {filtered && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {activeFilters.map(([name, patch]) => (
              <Button
                compact
                key={name}
                label={name}
                spokenLabel={tr(
                  `Remove filter, ${name}`,
                  `Poista suodatin, ${name}`,
                )}
                icon="xmark"
                onPress={() => update(patch)}
              />
            ))}
          </View>
        )}
      </View>
      {scope === "browse" && category === "lists" && showPicks(filters) && (
        <Picks compact />
      )}
      {found.length ? (
        <Grid>
          {found.map((item, index) => (
            <Card
              key={item.id}
              person={category === "people"}
              tile={category !== "people"}
              tone={index}
              name={item.name}
              source={item.art && art[item.art]}
              status={category === "wishes" ? status(item.id) : undefined}
              info={[
                item.owner === "wishlist" ? "Wishlist" : `@${item.owner}`,
                item.wishInfo,
                category === "lists" ? listSummary(data, s, item.id, tr) : "",
              ]
                .filter(Boolean)
                .join("\n")}
              onPress={() => open(category, item.id)}
            />
          ))}
        </Grid>
      ) : (
        <Panel>
          <Label>
            {filters.query || filtered
              ? tr("No matches.", "Ei osumia.")
              : tr("Nothing saved here yet.", "Ei vielä suosikkeja.")}
          </Label>
          {filters.query || filtered ? (
            <Button
              label={tr("Show all", "Näytä kaikki")}
              onPress={() => {
                clearSearch((n) => n + 1);
                update(initialFilters());
              }}
            />
          ) : (
            <Button
              label={t("Browse")}
              onPress={() =>
                set((old) => ({
                  ...old,
                  tab: "browse",
                  stacks: { ...old.stacks, browse: ["browse"] },
                  choseFavoriteCategory:
                    old.choseFavoriteCategory || scope === "favorites",
                  categories: { ...old.categories, browse: category },
                }))
              }
            />
          )}
        </Panel>
      )}
      {scope === "browse" && s.signed && (
        <Button
          label={tr("How Wishlist works", "Näin Wishlist toimii")}
          onPress={() => go("welcome")}
        />
      )}
    </Screen>
  );
}
