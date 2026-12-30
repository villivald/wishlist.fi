import { useState } from "react";
import { Keyboard, useWindowDimensions, View } from "react-native";
import { activeFilters, FilterEditor } from "./filters";
import { Pagination } from "./pagination";
import { DiscoveryPicks, ListGallery } from "./discovery";
import { Card, Grid } from "../cards";
import {
  Button,
  Choices,
  Field,
  Label,
  Panel,
  Row,
  useControls,
} from "../prototype/ui";
import { Picture, type Reader } from "./artwork";
import type { Content, CollectionTarget } from "./load";
import type { Navigation } from "./navigation";
import type { HoldPhase } from "./wish-hold";

type Result = Extract<Content, { kind: "collection" }>["collection"];
type Wish = Extract<Result, { view: "wishes" }>["items"][number];

export function CollectionHeader({
  target,
  nav,
  choose,
  data,
  controller,
  counts,
}: {
  target: CollectionTarget;
  nav: Navigation;
  choose: Navigation["choose"];
  data?: Result;
  controller: Reader;
  counts?: Result["counts"];
}) {
  const { t } = useControls();
  const fi = t.locale === "fi";
  const tr = (en: string, fin: string) => (fi ? fin : en);
  const [editing, edit] = useState(false);
  const favorites = target.kind === "favorites";
  const view = data?.view ?? target.view ?? (favorites ? undefined : "lists");
  const filters = activeFilters(target, fi);
  const { fontScale } = useWindowDimensions();
  const filterLabel = fi && fontScale > 1.55 ? "Suodata" : t("Filters");
  const error =
    (target.q?.length ?? 0) > 120
      ? t("Use at most 120 characters for your search.")
      : undefined;
  const searchLabel =
    view === "people"
      ? t("Search people")
      : view === "wishes"
        ? t("Search wishes")
        : t("Search lists");
  return (
    <>
      <Row>
        <View style={{ flexShrink: 1 }}>
          <Label kind="heading">
            {favorites ? t("Favorites") : t("Browse")}
          </Label>
        </View>
        <Button
          compact
          testID="collection-filters"
          icon="line.3.horizontal.decrease"
          kind="plain"
          count={filters.length}
          label={filterLabel}
          spokenLabel={
            filters.length ? `${filterLabel} (${filters.length})` : filterLabel
          }
          disabled={!view || !!error}
          onPress={() => {
            Keyboard.dismiss();
            edit(true);
          }}
        />
      </Row>
      <Choices
        swipe
        items={
          [
            ["lists", t("Lists")],
            ["wishes", t("Wishes")],
            ["people", t("People")],
          ] as const
        }
        selected={view}
        choose={choose}
        counts={favorites ? (counts ?? null) : undefined}
      />
      <View style={{ gap: 6 }}>
        <Field
          testID="collection-search"
          label={searchLabel}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          placeholder={
            !view
              ? ""
              : view === "people"
                ? tr("Name or @username", "Nimi tai @käyttäjänimi")
                : view === "lists"
                  ? tr("List title or @owner", "Listan nimi tai @omistaja")
                  : tr("Wish, list or @owner", "Toive, lista tai @omistaja")
          }
          value={target.q ?? ""}
          editable={!!view}
          error={error}
          onChangeText={(q) => nav.search({ ...target, view, q })}
        />
        {!!filters.length && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {filters.map(([label, change]) => (
              <Button
                compact
                key={label}
                icon="xmark"
                label={label}
                spokenLabel={tr(
                  `Remove filter, ${label}`,
                  `Poista suodatin, ${label}`,
                )}
                onPress={() => nav.search({ ...target, view, ...change })}
              />
            ))}
          </View>
        )}
      </View>
      {editing && (
        <FilterEditor
          controller={controller}
          target={{ ...target, view }}
          close={() => edit(false)}
          apply={(next) => {
            edit(false);
            nav.search(next);
          }}
        />
      )}
    </>
  );
}

export function Collection({
  data,
  target,
  controller,
  nav,
  price,
  quickActions,
}: {
  data: Result;
  target: CollectionTarget;
  controller: Reader;
  nav: Navigation;
  price: (item: Wish) => string;
  quickActions?: (listId: string, wishId: string, phase: HoldPhase) => void;
}) {
  const { t } = useControls();
  const fi = t.locale === "fi";
  const { owner } = target;
  const { counts, page, hasNextPage, view, totalPages } = data;
  const filtered = !!target.q?.trim() || activeFilters(target, fi).length > 0;
  return (
    <>
      {data.view === "people" && (
        <Grid>
          {data.items.map((person) => (
            <Card
              person
              premium={person.premiumBadge}
              key={person.username}
              id={`person-${person.username}`}
              name={person.name || `@${person.username}`}
              info={[
                person.name && `@${person.username}`,
                fi
                  ? `Julkisia listoja ${person.publicListCount}`
                  : `Public lists · ${person.publicListCount}`,
              ]
                .filter(Boolean)
                .join("\n")}
              media={
                person.image && (
                  <Picture
                    key={person.image.id}
                    source={person.image}
                    controller={controller}
                    size="avatar"
                    avatarSize={44}
                  />
                )
              }
              onPress={() =>
                nav.open({
                  kind: "person",
                  username: person.username,
                  page: 1,
                })
              }
            />
          ))}
        </Grid>
      )}
      {data.view === "lists" && (
        <>
          <DiscoveryPicks
            compact
            items={data.items.filter((item) => item.featured)}
            controller={controller}
            nav={nav}
          />
          <ListGallery
            items={data.items.filter((item) => !item.featured)}
            controller={controller}
            nav={nav}
            source={target.kind}
          />
        </>
      )}
      {data.view === "wishes" && (
        <Grid tiles>
          {data.items.map((wish) => (
            <Card
              tile
              key={wish.id}
              id={wish.id}
              quickActions={
                quickActions
                  ? (phase) => quickActions(wish.listId, wish.id, phase)
                  : undefined
              }
              name={wish.title}
              byline={
                wish.ownerUsername ? `@${wish.ownerUsername}` : "Wishlist"
              }
              info={price(wish)}
              status={
                wish.status === "mine"
                  ? t("Reserved by you")
                  : wish.status === "reserved"
                    ? t("Reserved")
                    : undefined
              }
              onPress={() =>
                nav.open({
                  kind: "wish",
                  listId: wish.listId,
                  wishId: wish.id,
                  from: target.kind === "browse" ? "browse" : undefined,
                })
              }
              media={
                wish.image && (
                  <Picture
                    key={wish.image.id}
                    source={wish.image}
                    controller={controller}
                    size="wishTile"
                  />
                )
              }
            />
          ))}
        </Grid>
      )}
      {!data.items.length && (
        <Panel>
          {page > 1 ? (
            <>
              <Label>
                {fi ? "Tämä sivu on nyt tyhjä." : "This page is empty now."}
              </Label>
              <Button
                label={
                  fi ? "Palaa viimeiselle sivulle" : "Return to the last page"
                }
                onPress={() =>
                  nav.paginate(Math.min(totalPages ?? 1, page - 1), view)
                }
              />
            </>
          ) : filtered ? (
            <>
              <Label>{fi ? "Ei osumia." : "No matches."}</Label>
              <Button
                label={fi ? "Näytä kaikki" : "Show all"}
                onPress={() => nav.search({ kind: target.kind, view, page: 1 })}
              />
            </>
          ) : counts ? (
            <>
              <Label>
                {fi ? "Ei vielä suosikkeja." : "Nothing saved here yet."}
              </Label>
              <Button
                label={t("Browse")}
                onPress={() => {
                  nav.select("browse", true);
                  nav.search({ kind: "browse", view, page: 1 });
                }}
              />
            </>
          ) : (
            <Label>{t("No results found")}</Label>
          )}
        </Panel>
      )}
      {target.kind === "browse" && !owner && (
        <Button
          label={fi ? "Näin Wishlist toimii" : "How Wishlist works"}
          onPress={nav.home}
        />
      )}
      {!!data.items.length && (
        <Pagination
          key={page}
          page={page}
          totalPages={totalPages ?? page + Number(hasNextPage)}
          go={(number) => nav.paginate(number, view)}
        />
      )}
    </>
  );
}
