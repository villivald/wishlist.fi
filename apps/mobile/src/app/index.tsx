import { useLocalSearchParams } from "expo-router";
import { Prototype } from "../prototype/demo";

export default function WishlistDemo() {
  const { demo, lang, appearance } = useLocalSearchParams<{
    demo?: string;
    lang?: string;
    appearance?: string;
  }>();
  return <Prototype demo={demo} lang={lang} appearance={appearance} />;
}
