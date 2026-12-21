import { useMemo, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { parseDiscoveryQuery } from "@/features/discovery/service/query";
import { currencies } from "@/features/wish/utils/money";
import { resolveLocale } from "@/i18n/config";
import { translateMessage } from "@/i18n/text";
import {
  Button,
  Choices,
  Field,
  Label,
  Toggle,
  styles,
  useControls,
} from "../prototype/ui";
import type { Reader } from "./artwork";
import type { CollectionTarget, Filters } from "./load";
import { useRecords } from "./use-records";

export function activeFilters(f: CollectionTarget, fi: boolean) {
  const chips: [string, Filters][] = [];
  if (f.owner) chips.push([`@${f.owner}`, { owner: undefined }]);
  if (f.reservable)
    chips.push([
      fi ? "Varattavissa" : "Available to reserve",
      { reservable: undefined },
    ]);
  if (f.sort && f.sort !== "newest") {
    const name = {
      title: "A–Z",
      priority: fi ? "Tärkeys" : "Priority",
      "price-low": fi ? "Hinta ↑" : "Price ↑",
      "price-high": fi ? "Hinta ↓" : "Price ↓",
    }[f.sort];
    chips.push([name, { sort: undefined }]);
  }
  if (f.priority) chips.push([`★ ≥ ${f.priority}`, { priority: undefined }]);
  if (f.currency)
    chips.push([
      f.currency,
      {
        currency: undefined,
        min: undefined,
        max: undefined,
        ...(f.sort?.startsWith("price-") && { sort: undefined }),
      },
    ]);
  if (f.min) chips.push([`≥ ${f.min}`, { min: undefined }]);
  if (f.max) chips.push([`≤ ${f.max}`, { max: undefined }]);
  return chips;
}

type PreviewProps = { controller: Reader; target: CollectionTarget };
function OwnerMatches({
  controller,
  target,
  choose,
}: PreviewProps & { choose: (username: string) => void }) {
  const { t } = useControls();
  const request = useMemo(
    () => ({ kind: "preview", mode: "owners", target }) as const,
    [target],
  );
  const { result, refresh } = useRecords(
    controller,
    request,
    resolveLocale(t.locale),
  );
  if (!result) return null;
  if (typeof result === "string" || result.kind !== "owners")
    return <Button label={t("Try again")} onPress={refresh} />;
  if (!result.owners.length)
    return (
      <Label kind="note">
        {t.locale === "fi" ? "Ei osumia." : "No matches."}
      </Label>
    );
  return result.owners.map((p) => (
    <Button
      kind="row"
      key={p.username}
      testID={`filter-owner-${p.username}`}
      label={[p.name, `@${p.username}`].filter(Boolean).join(" · ")}
      onPress={() => choose(p.username)}
    />
  ));
}

function Apply({
  controller,
  target,
  apply,
}: PreviewProps & { apply: () => void }) {
  const { t } = useControls();
  const request = useMemo(
    () => ({ kind: "preview", mode: "count", target }) as const,
    [target],
  );
  const { result } = useRecords(controller, request, resolveLocale(t.locale));
  const count =
    typeof result === "object" && result.kind === "count"
      ? ` (${result.total})`
      : "";
  return (
    <Button
      testID="apply-filters"
      kind="primary"
      label={`${t.locale === "fi" ? "Näytä tulokset" : "Show results"}${count}`}
      onPress={apply}
    />
  );
}

export function FilterEditor({
  target,
  controller,
  close,
  apply,
}: PreviewProps & {
  close: () => void;
  apply: (value: CollectionTarget) => void;
}) {
  const { c, t, reduceMotion } = useControls();
  const fi = t.locale === "fi";
  const tr = (en: string, fiText: string) => (fi ? fiText : en);
  const [draft, setDraft] = useState({ ...target, page: 1 });
  const [name, typeName] = useState("");
  const { kind, view, q } = draft;
  const lookup = useMemo(
    () => ({ kind, view, q: name.trim(), page: 1 }),
    [kind, view, name],
  );
  const wishes = view === "wishes";
  const patch = (change: Filters) =>
    setDraft((prev) => ({ ...prev, ...change }));
  const { error } = parseDiscoveryQuery({
    ...draft,
    page: "1",
    view: view === "people" ? "users" : view,
  });
  const reset = () => {
    Keyboard.dismiss();
    typeName("");
    setDraft({ kind, view, q, page: 1 });
  };
  const priceOrder = draft.sort?.startsWith("price-");
  const { fontScale, height } = useWindowDimensions();
  const inline = fontScale > 1.55 || height < 600;
  const action = (
    <View style={[styles.action, { borderColor: c.border }]}>
      {error ? (
        <Label kind="error">{translateMessage(t.locale, error)}</Label>
      ) : (
        <Apply
          controller={controller}
          target={draft}
          apply={() => apply(draft)}
        />
      )}
    </View>
  );
  return (
    <Modal
      visible
      animationType={reduceMotion ? "none" : "slide"}
      onRequestClose={close}
    >
      <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }}>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          <View style={styles.header}>
            <Button kind="plain" compact label={t("Cancel")} onPress={close} />
          </View>
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
          >
            <Label kind="heading">
              {fi && inline ? "Suodata" : t("Filters")}
            </Label>
            <Label kind="bold">{t("Sort by")}</Label>
            <Choices<NonNullable<Filters["sort"]>>
              items={[
                ["newest", tr("Newest", "Uusimmat")],
                ["title", "A–Z"],
                ...(wishes ? [["priority", t("Priority")] as const] : []),
              ]}
              selected={draft.sort ?? "newest"}
              choose={(sort) => patch({ sort })}
            />
            {wishes && (
              <Choices<NonNullable<Filters["sort"]>>
                items={[
                  ["price-low", tr("Price ↑", "Hinta ↑")],
                  ["price-high", tr("Price ↓", "Hinta ↓")],
                ]}
                selected={draft.sort}
                choose={(sort) => patch({ sort })}
              />
            )}
            {view !== "people" && (
              <>
                <Toggle
                  label={tr(
                    "Available to reserve",
                    inline ? "Voi varata" : "Varattavissa",
                  )}
                  value={!!draft.reservable}
                  onChange={(on) =>
                    patch({ reservable: on ? "on" : undefined })
                  }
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
                    onPress={() => patch({ owner: undefined })}
                  />
                ) : (
                  <>
                    <Field
                      testID="find-owner"
                      label={tr("Find owner", "Etsi omistaja")}
                      placeholder={tr(
                        "Name or @username",
                        "Nimi tai @käyttäjänimi",
                      )}
                      returnKeyType="search"
                      autoCapitalize="none"
                      autoCorrect={false}
                      clearButtonMode="while-editing"
                      maxLength={120}
                      value={name}
                      onChangeText={typeName}
                    />
                    {!!lookup.q && (
                      <OwnerMatches
                        controller={controller}
                        target={lookup}
                        choose={(owner) => {
                          Keyboard.dismiss();
                          patch({ owner });
                          typeName("");
                        }}
                      />
                    )}
                  </>
                )}
              </>
            )}
            {wishes && (
              <>
                <Label kind="bold">{t("Minimum priority")}</Label>
                <Choices
                  items={
                    [
                      ["", tr("Any", "Kaikki")],
                      ["1", "1"],
                      ["2", "2"],
                      ["3", "3"],
                      ["4", "4"],
                      ["5", "5"],
                    ] as const
                  }
                  spokenLabel={(value) =>
                    value
                      ? tr(
                          `Minimum priority ${value} of 5`,
                          `Tärkeys vähintään ${value}/5`,
                        )
                      : tr("Any priority", "Ei vähimmäisrajaa")
                  }
                  selected={draft.priority ?? ""}
                  choose={(priority) =>
                    patch({ priority: priority || undefined })
                  }
                />
                <Label kind="bold">{t("Currency")}</Label>
                <Choices
                  items={[
                    ["", tr("Any", "Kaikki")] as const,
                    ...currencies.map((code) => [code, code] as const),
                  ]}
                  spokenLabel={(value) =>
                    value || tr("Any currency", "Kaikki valuutat")
                  }
                  selected={draft.currency ?? ""}
                  choose={(currency) =>
                    patch({ currency: currency || undefined })
                  }
                />
                <Field
                  testID="minimum-price"
                  label={fi && inline ? "Hinta alkaen" : t("Minimum price")}
                  value={draft.min ?? ""}
                  keyboardType="decimal-pad"
                  maxLength={24}
                  onChangeText={(min) => patch({ min: min || undefined })}
                />
                <Field
                  testID="maximum-price"
                  label={fi && inline ? "Hinta enintään" : t("Maximum price")}
                  value={draft.max ?? ""}
                  keyboardType="decimal-pad"
                  maxLength={24}
                  onChangeText={(max) => patch({ max: max || undefined })}
                />
                {(priceOrder || draft.min || draft.max) && (
                  <Label kind="note">
                    {tr(
                      "Only wishes priced in the selected currency are included.",
                      "Mukana ovat vain valitussa valuutassa hinnoitellut toiveet.",
                    )}
                  </Label>
                )}
              </>
            )}
            <Button
              kind="plain"
              label={tr(
                "Reset filters",
                inline ? "Nollaa" : "Nollaa suodattimet",
              )}
              onPress={reset}
            />
            {inline && action}
          </ScrollView>
          {!inline && action}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
