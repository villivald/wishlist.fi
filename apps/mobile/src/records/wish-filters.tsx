import { useState } from "react";
import { Button, Choices, Panel, Toggle, useControls } from "../prototype/ui";
import type { WishSort } from "@/mobile-api/v1/wish-actions";
import type { Destination } from "./load";

type ListTarget = Extract<Destination, { kind: "list" }>;
export function WishFilters({
  target,
  change,
}: {
  target: ListTarget;
  change: (value: ListTarget) => void;
}) {
  const { t } = useControls();
  const fi = t.locale === "fi";
  const [open, show] = useState(false);
  const items: readonly (readonly [WishSort, string])[] = [
    ["newest", fi ? "Uusimmat" : "Newest"],
    ["oldest", fi ? "Vanhimmat" : "Oldest"],
    ["priority", fi ? "Tärkeys" : "Priority"],
    ["title", fi ? "Nimi" : "Title"],
  ];
  const sort = target.sort ?? "newest";
  const reserved = fi ? "Vain varatut toiveet" : "Only reserved wishes";
  return (
    <>
      <Button
        compact
        kind="plain"
        icon="arrow.up.arrow.down"
        testID="sort-wishes"
        label={[
          items.find(([key]) => key === sort)?.[1],
          target.onlyReserved && reserved,
        ]
          .filter(Boolean)
          .join(" · ")}
        onPress={() => show(!open)}
      />
      {open && (
        <Panel>
          <Choices
            twoColumns
            items={items}
            selected={sort}
            choose={(value) => {
              show(false);
              change({
                ...target,
                sort: value,
                page: 1,
                fulfilledPage: target.fulfilledPage ? 1 : undefined,
              });
            }}
          />
          <Toggle
            testID="reserved-filter"
            label={reserved}
            value={!!target.onlyReserved}
            onChange={(onlyReserved) => {
              show(false);
              change({
                ...target,
                onlyReserved,
                page: 1,
                fulfilledPage: undefined,
              });
            }}
          />
        </Panel>
      )}
    </>
  );
}
