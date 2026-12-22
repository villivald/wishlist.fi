import { useEffect, useRef, useState } from "react";
import { Share } from "react-native";
import { uuid } from "expo";
import { File, Paths } from "expo-file-system";
import { Image } from "expo-image";
import { encodeBase64 } from "@oslojs/encoding";
import type { AccessDetails } from "@/mobile-api/v1/sharing-contracts";
import { Button, Label, Panel, Toggle, useControls } from "../prototype/ui";
import type { Controller } from "./artwork";
import { RequestError } from "../auth/api";
import { phoneTestPaths, phoneTestWebsite } from "./test-links";
import { ShareRecord } from "./share";

export function SharePanel({
  data,
  controller,
  origin,
  guests,
  visibility,
}: {
  data: AccessDetails;
  controller: Controller;
  origin: string;
  guests: () => void;
  visibility: () => void;
}) {
  const { t } = useControls();
  const locale = t.locale === "fi" ? "fi" : "en";
  const tr = (en: string, fi: string) => (locale === "fi" ? fi : en);
  const [guest, toggle] = useState(false);
  if (data.access === "HIDDEN")
    return (
      <>
        <Label>
          {tr(
            "Change visibility before sharing this list.",
            "Muuta näkyvyyttä ennen listan jakamista.",
          )}
        </Label>
        <Button kind="row" label={t("List visibility")} onPress={visibility} />
      </>
    );
  const useGuest = guest && (data.premium || data.guestCount > 0);
  return (
    <>
      {(data.premium || data.guestCount > 0) && (
        <Toggle
          label={tr(
            "Use read-only guest link",
            "Käytä vain luku -vieraslinkkiä",
          )}
          value={useGuest}
          onChange={toggle}
        />
      )}
      <Panel tone={0}>
        {useGuest ? (
          <>
            <Label>
              {tr(
                "Anyone with the guest link can view available wishes without signing in.",
                "Vieraslinkin saanut näkee vapaat toiveet kirjautumatta.",
              )}
            </Label>
            <Label kind="note">
              {tr(
                "Copy or share a new address when you create it. Existing addresses can’t be retrieved.",
                "Kopioi tai jaa uusi osoite luodessasi linkin. Vanhoja osoitteita ei voi hakea uudelleen.",
              )}
            </Label>
            <Button
              kind="primary"
              icon="link"
              label={tr("Guest links", "Vieraslinkit")}
              onPress={guests}
            />
          </>
        ) : (
          <ShareRecord
            standalone
            origin={origin}
            locale={locale}
            target={{ kind: "list", listId: data.id, page: 1 }}
          >
            {data.premium ? (
              <QrCard
                key={JSON.stringify([data.title, data.access, locale])}
                controller={controller}
                origin={origin}
                id={data.id}
                title={data.title}
                access={data.access}
              />
            ) : (
              <Label kind="note">
                {tr(
                  "QR cards require the list owner’s Premium.",
                  "QR-kortti edellyttää listan omistajan Premium-tilausta.",
                )}
              </Label>
            )}
          </ShareRecord>
        )}
      </Panel>
    </>
  );
}

function QrCard({
  controller,
  origin,
  id,
  title,
  access,
}: {
  controller: Controller;
  origin: string;
  id: string;
  title: string;
  access: "PUBLIC" | "PRIVATE";
}) {
  const { t } = useControls();
  const locale = t.locale === "fi" ? "fi" : "en";
  const tr = (en: string, fi: string) => (locale === "fi" ? fi : en);
  const [uri, preview] = useState("");
  const [error, warn] = useState("");
  const [busy, working] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );
  async function generate(exporting: boolean) {
    if (active.current) return;
    const task = new AbortController();
    active.current = task;
    working(true);
    warn("");
    const timeout = setTimeout(() => task.abort(), 22000);
    let file: File | undefined;
    try {
      const sample =
        !!phoneTestWebsite(origin) &&
        phoneTestPaths.includes(`/${locale}/lists/${id}`);
      const bytes = await controller.card(
        id,
        { title, access, locale, sample },
        task.signal,
      );
      clearTimeout(timeout);
      if (active.current !== task || task.signal.aborted) return;
      const source = `data:image/png;base64,${encodeBase64(bytes)}`;
      if (exporting && source !== uri) {
        preview(source);
        warn(
          tr(
            "The card changed. Review it before sharing.",
            "Kortti muuttui. Tarkista se ennen jakamista.",
          ),
        );
        return;
      }
      if (!exporting) {
        preview(source);
        return;
      }
      file = new File(Paths.cache, `wishlist-${uuid.v4()}.png`);
      file.write(bytes);
      await Share.share({ url: file.uri });
    } catch (reason) {
      if (active.current !== task) return;
      preview("");
      const code = reason instanceof RequestError ? reason.code : "connection";
      warn(
        code === "not_found"
          ? tr(
              "Check list access, visibility and the owner’s Premium.",
              "Tarkista käyttöoikeudet, näkyvyys ja omistajan Premium-tilaus.",
            )
          : code === "rate_limited"
            ? tr(
                "Too many cards. Try again later.",
                "Liian monta korttia. Yritä myöhemmin uudelleen.",
              )
            : tr(
                "Couldn’t open the card. Try again.",
                "Korttia ei voitu avata. Yritä uudelleen.",
              ),
      );
    } finally {
      clearTimeout(timeout);
      try {
        if (file?.exists) file.delete();
      } catch {
        if (active.current === task)
          warn(
            tr(
              "Couldn’t remove the temporary card from the app cache.",
              "Väliaikaista korttia ei voitu poistaa sovelluksen välimuistista.",
            ),
          );
      }
      if (active.current === task) {
        active.current = null;
        working(false);
      }
    }
  }
  return (
    <>
      {access === "PRIVATE" && (
        <Label kind="note">
          {tr(
            "The card reveals the list title. Scanning it still requires access.",
            "Kortissa näkyy listan nimi. QR-koodi ei anna käyttöoikeutta.",
          )}
        </Label>
      )}
      <Button
        testID="preview-card"
        icon="qrcode"
        disabled={busy}
        label={
          uri
            ? tr("Close QR card", "Sulje QR-kortti")
            : tr("Preview QR card", "Esikatsele QR-korttia")
        }
        onPress={() => {
          if (uri) {
            preview("");
            warn("");
          } else void generate(false);
        }}
      />
      {busy && (
        <Label kind="note">
          {tr("Preparing card…", "Valmistellaan korttia…")}
        </Label>
      )}
      {!!error && <Label kind="error">{error}</Label>}
      {!!uri && (
        <>
          <Image
            testID="card-image"
            source={{ uri }}
            cachePolicy="none"
            style={{ width: "100%", aspectRatio: 1.5, borderRadius: 12 }}
            accessible
            accessibilityLabel={tr("QR card for this list", "Listan QR-kortti")}
            onError={() => {
              preview("");
              warn(tr("Try again.", "Yritä uudelleen."));
            }}
          />
          <Label kind="note">
            {tr(
              "1200 × 800 PNG · Choose Save to Files or share the card.",
              "1200 × 800 PNG · Valitse Tallenna Tiedostoihin tai jaa kortti.",
            )}
          </Label>
          <Button
            testID="export-card"
            disabled={busy}
            icon="square.and.arrow.up"
            label={tr("Save or share card", "Tallenna tai jaa kortti")}
            onPress={() => void generate(true)}
          />
        </>
      )}
    </>
  );
}
