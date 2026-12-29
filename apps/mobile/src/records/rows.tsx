import { useState, type ReactNode, type ComponentProps } from "react";
import {
  Pressable,
  View,
  ScrollView,
  Modal,
  KeyboardAvoidingView,
  useWindowDimensions,
} from "react-native";
import {
  Avatar,
  Button,
  Label,
  Icon,
  styles,
  useControls,
  useTrigger,
} from "../prototype/ui";

export function ActionRow({
  label,
  detail,
  icon,
  leading,
  onPress,
  testID,
  disabled = false,
  spokenLabel,
  tail,
  divider = false,
  chevron = true,
}: {
  label: string;
  detail?: string;
  icon?: ComponentProps<typeof Icon>["name"];
  leading?: ReactNode;
  onPress: () => void;
  testID?: string;
  disabled?: boolean;
  spokenLabel?: string;
  tail?: string;
  divider?: boolean;
  chevron?: boolean;
}) {
  const { c } = useControls();
  const trigger = useTrigger(testID ?? label, onPress);
  const { fontScale, width } = useWindowDimensions();
  const stackTail = fontScale > 1.25 || width / fontScale < 340;
  return (
    <Pressable
      accessibilityRole="button"
      testID={testID}
      disabled={disabled}
      accessibilityLabel={
        spokenLabel ?? [label, detail, tail].filter(Boolean).join(", ")
      }
      accessibilityState={{ disabled }}
      {...trigger}
      style={({ pressed }) => [
        styles.split,
        {
          minHeight: 50,
          paddingVertical: 9,
          opacity: pressed || disabled ? 0.6 : 1,
        },
        divider && { borderTopWidth: 1, borderColor: c.border },
      ]}
    >
      {leading ?? (icon && <Icon name={icon} color={c.ink} size={20} />)}
      <View style={styles.copy}>
        <Label kind="bold">{label}</Label>
        {!!detail && <Label kind="note">{detail}</Label>}
        {tail && stackTail && <Label kind="note">{tail}</Label>}
      </View>
      {tail && !stackTail && <Label kind="bold">{tail}</Label>}
      {chevron && <Icon name="chevron.right" color={c.muted} size={14} />}
    </Pressable>
  );
}

export function ActionSheet({
  children,
  close,
  title,
  leading,
  subtitle,
}: {
  leading?: ReactNode;
  subtitle?: string;
  children: ReactNode;
  close: () => void;
  title: string;
}) {
  const { c, t, reduceMotion } = useControls();
  return (
    <Modal
      transparent
      animationType={reduceMotion ? "none" : "slide"}
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        behavior="padding"
        style={{
          flex: 1,
          justifyContent: "flex-end",
          backgroundColor: "#19182966",
        }}
      >
        <View
          accessibilityViewIsModal
          onAccessibilityEscape={close}
          style={{
            backgroundColor: c.paper,
            maxHeight: "92%",
            borderTopLeftRadius: 26,
            borderTopRightRadius: 26,
            paddingTop: 10,
            paddingBottom: 30,
          }}
        >
          <View style={{ ...styles.split, paddingHorizontal: 18 }}>
            {leading}
            <View style={styles.copy}>
              <Label kind="title" lines={2} spokenLabel={title}>
                {title}
              </Label>
              {!!subtitle && (
                <Label kind="note" lines={1} spokenLabel={subtitle}>
                  {subtitle}
                </Label>
              )}
            </View>
            <Button
              label={t("Close")}
              iconOnly
              compact
              icon="xmark"
              kind="plain"
              onPress={close}
            />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            contentContainerStyle={{ padding: 18, gap: 12 }}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function MemberRow({
  name,
  username,
  role,
  children,
  self = false,
}: {
  name?: string | null;
  username: string;
  role: string;
  children?: ReactNode;
  self?: boolean;
}) {
  const { t, c } = useControls();
  const [expanded, show] = useState(false);
  const handle = "@" + username;
  const title =
    name?.trim() && name.toLowerCase() !== username.toLowerCase()
      ? name
      : handle;
  return (
    <View
      style={{
        gap: 10,
        borderBottomWidth: 1,
        borderColor: c.border,
        paddingVertical: 10,
      }}
    >
      <View style={styles.split}>
        <Avatar name={name?.trim() || username} size={40} />
        <View style={styles.copy}>
          <Label kind="bold">
            {title}
            {self && (t.locale === "fi" ? " (sinä)" : " (you)")}
          </Label>
          <Label kind="note">
            {title !== handle && handle + " · "}
            {role}
          </Label>
        </View>
        {children && (
          <Button
            compact
            iconOnly
            icon={expanded ? "xmark" : "ellipsis"}
            testID={"member-actions-" + username}
            label={
              expanded
                ? t("Close")
                : t("More options for {title}", { title: handle })
            }
            onPress={() => show(!expanded)}
          />
        )}
      </View>
      {expanded && children}
    </View>
  );
}
