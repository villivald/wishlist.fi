import { useState, type ReactNode, type ComponentRef, type Ref } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
} from "react-native-gesture-handler";
import Animated, {
  Easing,
  LinearTransition,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { shouldDismiss } from "../gestures";
import { settle } from "../use-horizontal";
import { Button, Label, styles, useControls } from "../prototype/ui";

const resize = LinearTransition.duration(200).easing(Easing.out(Easing.cubic));

export function ActionSheet({
  children,
  close,
  title,
  leading,
  subtitle,
  busy = false,
  gestures = false,
  actionList = false,
  confirmDismiss,
  scroll,
}: {
  leading?: ReactNode;
  subtitle?: string;
  children: ReactNode | ((dismiss: () => void) => ReactNode);
  close: () => void;
  title?: string;
  busy?: boolean;
  gestures?: boolean;
  actionList?: boolean;
  confirmDismiss?: (proceed: () => void) => void;
  scroll?: Ref<ComponentRef<typeof ScrollView>>;
}) {
  const { c, t, reduceMotion, contrast } = useControls();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const offset = useSharedValue(reduceMotion ? 0 : height);
  const start = useSharedValue(0);
  const size = useSharedValue(0);
  const presented = useSharedValue(false);
  const [leaving, leave] = useState(false);
  const motion = useAnimatedStyle(() => ({
    transform: [{ translateY: offset.get() }],
  }));
  // Layout can precede the native modal appearing. Start once, on the UI
  // thread, with the measured travel distance and the modal on screen.
  useAnimatedReaction(
    () => presented.get() && size.get() > 0,
    (ready, previous) => {
      if (!ready || previous || leaving || reduceMotion) return;
      offset.set(size.get() + 20);
      offset.set(
        withTiming(0, { duration: 260, easing: Easing.out(Easing.cubic) }),
      );
    },
  );
  const exit = () => {
    if (busy || leaving) return;
    if (reduceMotion) return close();
    leave(true);
    offset.set(
      withTiming(
        size.get() + 32,
        { duration: 185, easing: Easing.inOut(Easing.quad) },
        (done) => {
          if (done) scheduleOnRN(close);
        },
      ),
    );
  };
  const dismiss = () => {
    if (busy || leaving) return;
    if (confirmDismiss) {
      offset.set(withSpring(0, settle));
      confirmDismiss(exit);
    } else exit();
  };
  function release(distance: number, velocity: number) {
    if (shouldDismiss(distance, velocity, size.get())) dismiss();
    else offset.set(withSpring(0, settle));
  }
  // Only the fixed header owns the pull. A scroll within a long report
  // or an interaction with the keyboard must never dismiss the panel.
  const pan = usePanGesture({
    enabled: gestures && !busy && !leaving,
    maxPointers: 1,
    activeOffsetY: 6,
    failOffsetX: [-16, 16],
    onBegin: (e) => {
      "worklet";
      start.set(e.absoluteY);
    },
    onUpdate: (e) => {
      "worklet";
      if (!reduceMotion) offset.set(Math.max(0, e.absoluteY - start.get()));
    },
    onDeactivate: (e) => {
      "worklet";
      if (!e.canceled)
        scheduleOnRN(release, e.absoluteY - start.get(), e.velocityY);
      else offset.set(withSpring(0, settle));
    },
  });
  return (
    <Modal
      transparent
      animationType="none"
      onShow={() => presented.set(true)}
      onRequestClose={dismiss}
    >
      <GestureHandlerRootView style={{ flex: 1 }}>
        <KeyboardAvoidingView
          behavior="padding"
          style={{
            flex: 1,
            justifyContent: "flex-end",
            backgroundColor: gestures ? "transparent" : "#19182966",
            paddingTop: insets.top + 12,
          }}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            accessible={false}
            disabled={!gestures || busy || leaving}
            onPress={dismiss}
          />
          <Animated.View
            layout={gestures && !reduceMotion ? resize : undefined}
            accessibilityViewIsModal
            onAccessibilityEscape={dismiss}
            pointerEvents={leaving ? "none" : "auto"}
            onLayout={(e) => {
              const measured = e.nativeEvent.layout.height;
              if (measured > 0) size.set(measured);
            }}
            style={[
              {
                backgroundColor: c.paper,
                maxHeight: "96%",
                flexShrink: 1,
                borderTopLeftRadius: 26,
                borderTopRightRadius: 26,
                borderWidth: contrast ? 2 : 1,
                borderColor: contrast ? c.edge : c.border,
                borderBottomWidth: 0,
                shadowOffset: { width: 0, height: -5 },
                shadowColor: "#13111b",
                shadowOpacity: 0.16,
                shadowRadius: 15,
                paddingLeft: insets.left,
                paddingRight: insets.right,
                paddingBottom: Math.max(10, insets.bottom),
              },
              motion,
            ]}
          >
            <GestureDetector gesture={pan}>
              <View
                testID="sheet-header"
                style={{ paddingTop: 10, paddingHorizontal: 18, gap: 5 }}
              >
                {gestures && (
                  <View
                    style={{
                      alignSelf: "center",
                      width: 38,
                      height: 5,
                      borderRadius: 3,
                      backgroundColor: c.edge,
                    }}
                  />
                )}
                <View style={styles.split}>
                  {leading}
                  <View style={styles.copy}>
                    {title && (
                      <Label kind="title" lines={2} spokenLabel={title}>
                        {title}
                      </Label>
                    )}
                    {!!subtitle && (
                      <Label kind="note" lines={1} spokenLabel={subtitle}>
                        {subtitle}
                      </Label>
                    )}
                  </View>
                  <Button
                    label={t("Close")}
                    testID={gestures ? "sheet-close" : undefined}
                    iconOnly
                    compact
                    icon="xmark"
                    kind="plain"
                    disabled={busy || leaving}
                    onPress={dismiss}
                  />
                </View>
              </View>
            </GestureDetector>
            <ScrollView
              ref={scroll}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              contentContainerStyle={{
                paddingHorizontal: 18,
                paddingTop: 10,
                // Action rows have their own vertical padding and dividers.
                // The sheet already clears the home indicator.
                paddingBottom: actionList ? 0 : 16,
                gap: actionList ? 0 : 12,
              }}
            >
              {typeof children === "function" ? children(dismiss) : children}
            </ScrollView>
          </Animated.View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}
