import { useEffect, useImperativeHandle, useState, type Ref } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { postingCopy } from "@/features/moderation/posting-rules";
import { Button, Label, styles, useControls } from "../prototype/ui";
import type { Controller } from "./artwork";

export function PostingRules({
  controller,
  active,
  cancelRef,
  ready,
  close,
}: {
  controller: Controller;
  active: boolean;
  cancelRef: Ref<() => void>;
  ready: (value: true) => void;
  close: () => void;
}) {
  const { t, c } = useControls();
  const copy = postingCopy(t);
  const [step, setStep] = useState<"check" | "prompt" | "agree" | "retry">(
    "check",
  );
  useImperativeHandle(cancelRef, () => close, [close]);
  useEffect(() => {
    if (!active) return;
    if (step !== "check" && step !== "agree") return;
    const request = new AbortController();
    const timeout = setTimeout(() => {
      request.abort();
      setStep("retry");
    }, 15000);
    void controller
      .postingRules(step === "agree", request.signal)
      .then((accepted) => {
        if (request.signal.aborted) return;
        if (accepted) ready(true);
        else setStep("prompt");
      })
      .catch(() => {
        if (!request.signal.aborted) setStep("retry");
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      request.abort();
    };
  }, [controller, active, ready, step]);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }}>
      <View style={styles.header}>
        <Button
          navigation
          compact
          kind="plain"
          label={t("Cancel")}
          onPress={close}
          testID="cancel-rules"
        />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {step === "check" ? (
          <Label kind="note">{t("Loading editor…")}</Label>
        ) : step === "retry" ? (
          <>
            <Label kind="error">{copy.failure}</Label>
            <Button
              label={t("Try again")}
              kind="primary"
              onPress={() => setStep("check")}
            />
          </>
        ) : (
          <>
            <Label kind="heading">{copy.title}</Label>
            {copy.rules.map((rule) => (
              <Label key={rule}>{rule}</Label>
            ))}
            <Label kind="note">{copy.help}</Label>
            <Button
              kind="primary"
              label={copy.accept}
              testID="accept-rules"
              busy={step === "agree"}
              disabled={!active}
              onPress={() => setStep("agree")}
            />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
