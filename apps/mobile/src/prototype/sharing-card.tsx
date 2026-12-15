import { create } from "qrcode";
import { useState } from "react";
import { View } from "react-native";
import { Button, Label, useDemo } from "./ui";

// Draw whole modules on a white field, with a four-module quiet zone.
function Code({ url }: { url: string }) {
  const { tr } = useDemo();
  const { modules } = create(url);
  const unit = Math.floor(220 / (modules.size + 8));
  const rows = Array.from({ length: modules.size }, (_, row) => {
    const bars = [];
    for (let col = 0; col < modules.size;) {
      const start = col;
      while (col < modules.size && modules.get(row, col)) col++;
      if (col > start)
        bars.push(
          <View
            key={start}
            style={{
              position: "absolute",
              top: row * unit,
              left: start * unit,
              width: (col - start) * unit,
              height: unit,
              backgroundColor: "#000",
            }}
          />,
        );
      col++;
    }
    return bars;
  });
  return (
    <View
      accessible
      accessibilityLabel={tr(
        "QR code for the sample link",
        "Esimerkkilinkin QR-koodi",
      )}
      accessibilityRole="image"
      style={{
        alignSelf: "center",
        padding: 4 * unit,
        backgroundColor: "#fff",
      }}
    >
      <View style={{ width: modules.size * unit, height: modules.size * unit }}>
        {rows}
      </View>
    </View>
  );
}
export function SharingCard({ url }: { url: string }) {
  const { tr } = useDemo();
  const [show, setShow] = useState(false);
  return (
    <>
      <Button
        icon="qrcode"
        label={
          show
            ? tr("Hide QR code", "Piilota QR-koodi")
            : tr("Show QR code", "Näytä QR-koodi")
        }
        onPress={() => setShow(!show)}
      />
      {show && (
        <>
          <Code url={url} />
          <Label kind="note">
            {tr(
              "This preview encodes a sample address that won’t open a live list.",
              "Esikatselussa on esimerkkiosoite, joka ei avaa oikeaa listaa.",
            )}
          </Label>
        </>
      )}
    </>
  );
}
