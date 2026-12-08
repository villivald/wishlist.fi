import type { Locale } from "@/i18n/config";

type ListCopy = {
  title: string;
  description: string;
  homepageDescription: string;
};

export const curatedWishlistCopy = {
  children: {
    en: {
      title: "For Kids",
      homepageDescription: "For play and everyday family life.",
      description:
        "Ideas for children of different ages, with play and everyday family life in mind.",
    },
    fi: {
      title: "Lapsille",
      homepageDescription: "Leikkiin ja perheen yhteiseen arkeen.",
      description:
        "Ideoita eri-ikäisille lapsille niin leikkiin kuin perheen yhteiseen arkeen.",
    },
  },
  home: {
    en: {
      title: "Home",
      homepageDescription: "For daily routines and the way a room feels.",
      description:
        "A home wishlist that covers both the practical side of daily life and the way a space looks and feels.",
    },
    fi: {
      title: "Kotiin",
      homepageDescription: "Arjen tarpeista kodin tunnelmaan.",
      description:
        "Toiveita kotiin arjen tarpeista sisustukseen ja kodin tunnelmaan.",
    },
  },
  books: {
    en: {
      title: "Books",
      homepageDescription: "Beautiful books to read or simply leaf through.",
      description:
        "Beautiful and inspiring books on a range of subjects, to read or simply leaf through.",
    },
    fi: {
      title: "Kirjat",
      homepageDescription: "Kauniita kirjoja luettavaksi ja selailtavaksi.",
      description:
        "Kauniita ja inspiroivia kirjoja eri aihepiireistä, luettavaksi ja selailtavaksi.",
    },
  },
} satisfies Record<string, Record<Locale, ListCopy>>;
