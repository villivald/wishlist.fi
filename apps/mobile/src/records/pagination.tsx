import { useState } from "react";
import { Keyboard } from "react-native";
import { Button, Field, Row, useControls } from "../prototype/ui";
export function Pagination({
  page,
  totalPages,
  go,
}: {
  page: number;
  totalPages: number;
  go: (page: number) => void;
}) {
  const { t } = useControls();
  const fi = t.locale === "fi";
  const [open, show] = useState(false);
  const [value, type] = useState("");
  const valid = /^[1-9]\d*$/.test(value) && Number(value) <= totalPages;
  function jump() {
    if (!valid) return;
    Keyboard.dismiss();
    show(false);
    go(Number(value));
  }
  if (totalPages === 1 && page === 1) return null;
  return (
    <>
      <Row>
        {page > 1 && (
          <Button
            compact
            label={fi ? "Edellinen" : "Previous"}
            onPress={() => go(Math.min(page - 1, totalPages))}
          />
        )}
        <Button
          compact
          kind="plain"
          label={`${page} / ${totalPages}`}
          spokenLabel={
            fi
              ? `Sivu ${page} / ${totalPages}. Siirry sivulle`
              : `Page ${page} of ${totalPages}. Go to page`
          }
          icon="chevron.down"
          testID="choose-page"
          onPress={() => show(!open)}
        />
        {page < totalPages && (
          <Button
            compact
            label={fi ? "Seuraava" : "Next"}
            onPress={() => go(page + 1)}
          />
        )}
      </Row>
      {open && (
        <>
          <Field
            label={fi ? "Siirry sivulle" : "Go to page"}
            testID="page-number"
            autoFocus
            keyboardType="number-pad"
            value={value}
            onChangeText={type}
            onSubmitEditing={jump}
            error={
              value && !valid
                ? fi
                  ? `Valitse sivu 1–${totalPages}.`
                  : `Choose a page from 1 to ${totalPages}.`
                : undefined
            }
          />
          <Button
            label={fi ? "Siirry" : "Go"}
            disabled={!valid}
            onPress={jump}
          />
        </>
      )}
    </>
  );
}
