import { useState } from "react";
import { useSamples } from "./collections";
import { useCatalog } from "./discover";
import { audience, listTitle, toggleId } from "./library";
import { copyToLists, initialDraft, type Wish } from "./model";
import { Button, Label, Screen, Toggle, useDemo } from "./ui";

export function CopyWish() {
  const { s, tr, go } = useDemo();
  const [chosen, select] = useState<string[]>([]);
  const { all } = useSamples();
  const data = useCatalog();
  const item = data.wishes.find((w) => w.id === s.selection[s.tab].wishes);
  const source: Wish | undefined =
    s.tab === "mine"
      ? all.find((w) => w.id === s.selected)
      : item && !s.unavailable.includes(item.id)
        ? {
            ...initialDraft,
            list: item.list,
            id: 0,
            title: item.name,
            description: item.note,
            priority: item.priority,
            price: String(item.price),
            photo: { source: item.art, alt: "" },
          }
        : undefined;
  const destinations = s.owned.filter((l) => l.id !== source?.list);
  const title = tr("Copy wish", "Kopioi toive");
  if (!source || !s.signed)
    return (
      <Screen title={title}>
        <Label>{tr("Wish unavailable", "Toive ei ole saatavilla")}</Label>
      </Screen>
    );
  return (
    <Screen
      title={title}
      form
      action={
        <Button
          kind="primary"
          label={tr(
            `Copy to selected lists (${chosen.length})`,
            `Kopioi valituille listoille (${chosen.length})`,
          )}
          disabled={!chosen.length}
          onPress={() =>
            go("back", { ...copyToLists(s, source, chosen), notice: "copied" })
          }
        />
      }
    >
      <Label kind="title">{source.title}</Label>
      <Label>
        {tr(
          "Choose one or more of your lists. Each copy can be edited separately. Reservations and favorites stay with the original.",
          "Valitse yksi tai useampi oma lista. Voit muokata kopioita erikseen. Varaukset ja suosikit säilyvät alkuperäisellä toiveella.",
        )}
      </Label>
      {!destinations.length && (
        <Label>
          {tr("Create another list first.", "Luo ensin toinen lista.")}
        </Label>
      )}
      {destinations.map((list) => (
        <Toggle
          key={list.id}
          label={`${listTitle(list, tr)} · ${audience(list.visibility, tr)}`}
          value={chosen.includes(list.id)}
          onChange={() => select(toggleId(chosen, list.id))}
        />
      ))}
    </Screen>
  );
}
