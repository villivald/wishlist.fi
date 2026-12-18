import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";
export function useAccessibilityPreferences() {
  const [bold, setBold] = useState(false);
  const [contrast, setContrast] = useState(false);
  const [opaque, setOpaque] = useState(true);
  const [reduceMotion, setReduceMotion] = useState(true);
  useEffect(() => {
    void AccessibilityInfo.isReduceTransparencyEnabled().then(setOpaque);
    void AccessibilityInfo.isBoldTextEnabled().then(setBold);
    void AccessibilityInfo.isDarkerSystemColorsEnabled().then(setContrast);
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const subscriptions = [
      AccessibilityInfo.addEventListener(
        "reduceTransparencyChanged",
        setOpaque,
      ),
      AccessibilityInfo.addEventListener("boldTextChanged", setBold),
      AccessibilityInfo.addEventListener(
        "darkerSystemColorsChanged",
        setContrast,
      ),
      AccessibilityInfo.addEventListener(
        "reduceMotionChanged",
        setReduceMotion,
      ),
    ];
    return () => subscriptions.forEach((item) => item.remove());
  }, []);
  return { bold, contrast, reduceMotion, opaque };
}
