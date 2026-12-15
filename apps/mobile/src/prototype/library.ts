import { curatedWishlistCopy } from "@/features/discovery/service/curated-copy";
import type { ListThemeId } from "@/features/premium/themes";
import type { Category, Session, Tab } from "./model";

export type Audience = "public" | "private" | "hidden";
export type Member = {
  name: string;
  role: "member" | "admin";
  pending: boolean;
};
export type OwnedList = {
  id: string;
  title: string;
  description: string;
  visibility: Audience;
  theme: ListThemeId;
  enabled: boolean;
  members: Member[];
  cover?: string;
  alt?: string;
  guest?: number;
};
export function newList(id: string): OwnedList {
  return {
    id,
    title: "",
    description: "",
    visibility: "public",
    enabled: true,
    theme: "classic",
    members: [],
  };
}
export function sampleLists(): OwnedList[] {
  return [
    newList(""),
    {
      ...newList("party"),
      theme: "birthday",
      visibility: "private",
      members: [{ name: "Aino Lehtinen", role: "member", pending: false }],
    },
    {
      ...newList("winter"),
      theme: "festive",
      visibility: "hidden",
      enabled: false,
    },
  ];
}
export type Translate = (en: string, fi: string) => string;
export function listTitle(list: OwnedList, tr: Translate) {
  if (list.title) return list.title;
  if (list.id === "party") return tr("Birthday brunch", "Syntymäpäiväbrunssi");
  if (list.id === "winter") return tr("A quiet Christmas", "Rauhallinen joulu");
  return tr("Wishes for a day off", "Toiveita vapaapäivälle");
}
export function audience(value: Audience, tr: Translate) {
  if (value === "public") return tr("Public", "Julkinen");
  if (value === "hidden") return tr("Hidden", "Piilotettu");
  return tr("Invited people", "Kutsutut");
}
export function upsertList(s: Session, list: OwnedList) {
  const editing = s.owned.some((item) => item.id === list.id);
  return {
    listName: list.id,
    owned: editing
      ? s.owned.map((item) => (item.id === list.id ? list : item))
      : [list, ...s.owned],
    nextList: s.nextList + Number(!editing),
  };
}
export function withoutList(s: Session, id: string): Session {
  return {
    ...s,
    owned: s.owned.filter((item) => item.id !== id),
    wishes: s.wishes.filter((item) => item.list !== id),
    listName: "",
    selected: 0,
    stacks: { ...s.stacks, mine: ["mine"] },
    notice: null,
  };
}
export function toggleId(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [id, ...ids];
}
export type Selection = Record<Category, string>;
export function initialSelection(): Selection {
  return { lists: "garden", wishes: "flowers", people: "aino" };
}
export function selectItem(
  s: Session,
  category: Category,
  id: string,
): Pick<Session, "selection"> {
  return {
    selection: {
      ...s.selection,
      [s.tab]: { ...s.selection[s.tab], [category]: id },
    },
  };
}
export type Scope = "browse" | "favorites";
export type Filters = {
  query: string;
  order: "recent" | "az" | "price";
  available: boolean;
  owner: string;
};
export function initialFilters(): Filters {
  return { query: "", order: "recent", available: false, owner: "" };
}
function scopes() {
  return {
    lists: initialFilters(),
    people: initialFilters(),
    wishes: initialFilters(),
  };
}
export function library() {
  return {
    owned: sampleLists(),
    nextList: 1,
    removed: [] as number[],
    fulfilled: [] as number[],
    selection: {
      mine: initialSelection(),
      browse: initialSelection(),
      favorites: initialSelection(),
      reservations: initialSelection(),
    } satisfies Record<Tab, Selection>,
    filters: { browse: scopes(), favorites: scopes() },
    profile: { name: "Liisa Koski", username: "liisa", bio: "", avatar: "" },
    favorites: {
      lists: ["garden", "kitchen"],
      wishes: ["flowers", "coffee", "book"],
      people: ["aino", "elias"],
    } as Record<Category, string[]>,
    groups: {} as Partial<
      Record<string, { pending: string[]; joined: string[] }>
    >,
    groupMode: false,
    choseFavoriteCategory: false,
    reserved: [] as string[],
    unavailable: [] as string[],
    nextGuest: 1,
  };
}

export function catalog(
  tr: Translate,
  flowerTitle: string,
  flowerNote: string,
) {
  const people = [
    {
      id: "aino",
      name: "Aino Lehtinen",
      bio: tr("A balcony garden in Helsinki.", "Parvekepuutarha Helsingissä."),
    },
    {
      id: "elias",
      name: "Elias Berg",
      bio: tr(
        "Slow breakfasts and long walks.",
        "Hitaita aamiaisia ja pitkiä kävelyjä.",
      ),
    },
    {
      id: "sofia",
      name: "Sofia Laine",
      bio: tr("Books, prints and the sea.", "Kirjoja, grafiikkaa ja meri."),
    },
    {
      id: "kai",
      name: "Kai Niemi",
      bio: tr("Making a new home.", "Uutta kotia rakentamassa."),
    },
  ];
  const picks = (["children", "home", "books"] as const).map((key, index) => {
    const { en, fi } = curatedWishlistCopy[key];
    return {
      id: `pick-${key}`,
      owner: "wishlist",
      name: tr(en.title, fi.title),
      art: (["party", "leaves", "book"] as const)[index],
      intro: tr(en.homepageDescription, fi.homepageDescription),
      description: tr(en.description, fi.description),
    };
  });
  const lists = [
    {
      id: "garden",
      owner: "aino",
      name: tr("A little garden", "Pieni puutarha"),
      art: "flowers",
    },
    {
      id: "kitchen",
      owner: "elias",
      name: tr("Sunday mornings", "Sunnuntaiaamut"),
      art: "coffee",
    },
    {
      id: "reading",
      owner: "sofia",
      name: tr("Winter reading", "Talvilukemista"),
      art: "book",
    },
    {
      id: "home",
      owner: "kai",
      name: tr("First apartment", "Ensimmäinen koti"),
      art: "cosmos",
    },
    {
      id: "summer",
      owner: "aino",
      name: tr("At the summer cottage", "Kesämökillä"),
      art: "waves",
    },
    {
      id: "birthday",
      owner: "sofia",
      name: tr("A June birthday", "Kesäkuun syntymäpäivä"),
      art: "party",
    },
    ...picks,
  ] as const;
  const wishes = [
    {
      id: "flowers",
      list: "garden",
      name: flowerTitle,
      art: "tulips",
      price: 16,
      priority: "4",
      note: flowerNote,
    },
    {
      id: "coffee",
      list: "kitchen",
      name: tr("Porcelain coffee cup", "Posliininen kahvikuppi"),
      art: "coffee",
      price: 24,
      priority: "5",
      note: tr(
        "One cup and a matching saucer.",
        "Yksi kuppi ja siihen sopiva aluslautanen.",
      ),
    },
    {
      id: "book",
      list: "reading",
      name: tr("A secondhand novel", "Romaani antikvariaatista"),
      art: "book",
      price: 8,
      priority: "3",
      note: tr("Choose a book you loved.", "Valitse kirja, josta pidit."),
    },
    {
      id: "citrus",
      list: "garden",
      name: tr("A little lemon tree", "Pieni sitruunapuu"),
      art: "citrus",
      price: 35,
      priority: "5",
      note: tr(
        "Small enough for a sunny windowsill.",
        "Aurinkoiselle ikkunalaudalle sopiva.",
      ),
    },
    {
      id: "print",
      list: "home",
      name: tr("A colourful art print", "Värikäs taidejuliste"),
      art: "cosmos",
      price: 30,
      priority: "4",
      note: tr("For the wall above the sofa.", "Sohvan yläpuolelle."),
    },
    {
      id: "picnic",
      list: "summer",
      name: tr("A picnic by the lake", "Retki järven rannalle"),
      art: "waves",
      price: 0,
      priority: "",
      note: tr(
        "Bring a blanket. I’ll make tea.",
        "Tuo viltti, minä teen teetä.",
      ),
    },
    {
      id: "brunch",
      list: "birthday",
      name: tr("Breakfast together", "Yhteinen aamiainen"),
      art: "party",
      price: 18,
      priority: "3",
      note: tr(
        "A slow morning with friends.",
        "Kiireetön aamu ystävien kanssa.",
      ),
    },
    {
      id: "tea",
      list: "kitchen",
      name: tr("A tin of loose tea", "Rasiallinen irtoteetä"),
      art: "leaves",
      price: 12,
      priority: "2",
      note: tr(
        "Something fragrant, without caffeine.",
        "Tuoksuvaa ja kofeiinitonta.",
      ),
    },
    {
      id: "vase",
      list: "home",
      name: tr("A vase for wildflowers", "Maljakko luonnonkukille"),
      art: "flowers",
      price: 20,
      priority: "5",
      note: tr("A small vase in clear glass.", "Pieni kirkas lasimaljakko."),
    },
    {
      id: "poems",
      list: "reading",
      name: tr("Finnish poetry", "Suomalaista runoutta"),
      art: "winter",
      price: 21,
      priority: "4",
      note: tr(
        "For reading aloud on winter evenings.",
        "Ääneen luettavaksi talvi-iltoina.",
      ),
    },
    {
      id: "story",
      list: "pick-children",
      name: tr("A bedtime story", "Iltasatu"),
      art: "book",
      price: 14,
      priority: "",
      note: tr(
        "A picture book to read together.",
        "Kuvakirja yhdessä luettavaksi.",
      ),
    },
    {
      id: "birthday-kit",
      list: "pick-children",
      name: tr("Baking set", "Leivontasetti"),
      art: "party",
      price: 17,
      priority: "",
      note: tr(
        "Small tools for little hands.",
        "Pieniä välineitä pienille käsille.",
      ),
    },
    {
      id: "linen",
      list: "pick-home",
      name: tr("Linen tablecloth", "Pellavapöytäliina"),
      art: "leaves",
      price: 32,
      priority: "",
      note: tr("A botanical print.", "Kasviaiheinen kuosi."),
    },
    {
      id: "poster",
      list: "pick-home",
      name: tr("Floral print", "Kukkajuliste"),
      art: "flowers",
      price: 12,
      priority: "",
      note: tr("For a sunny corner.", "Aurinkoiseen nurkkaan."),
    },
    {
      id: "art-book",
      list: "pick-books",
      name: tr("A book of modern art", "Kirja modernista taiteesta"),
      art: "cosmos",
      price: 26,
      priority: "",
      note: tr(
        "A collection of abstract paintings.",
        "Kokoelma abstrakteja maalauksia.",
      ),
    },
    {
      id: "botany",
      list: "pick-books",
      name: tr("A gardener’s guide", "Puutarhaopas"),
      art: "tulips",
      price: 19,
      priority: "",
      note: tr("A guide to planting bulbs.", "Opas sipulikukkien istutukseen."),
    },
  ] as const;
  return { lists, wishes, people, picks };
}
export type Catalog = ReturnType<typeof catalog>;

export function wishSummary({ priority, price }: Catalog["wishes"][number]) {
  return [priority && `★ ${priority}/5`, `${price} €`]
    .filter(Boolean)
    .join(" · ");
}

export function spokenWishInfo(info: string, tr: Translate) {
  return info.replace(/★ ([1-5])\/5/, tr("Priority $1 of 5", "Tärkeys $1/5"));
}

export function listSummary(
  data: Catalog,
  s: Session,
  id: string,
  tr: Translate,
) {
  const wishes = data.wishes.filter((w) => w.list === id);
  const total = wishes.length;
  if (data.picks.some((p) => p.id === id))
    return total === 1
      ? tr("1 wish", "1 toive")
      : tr(`${total} wishes`, `${total} toivetta`);
  const reserved = wishes.filter(
    (w) => s.reserved.includes(w.id) || s.unavailable.includes(w.id),
  ).length;
  const free = total - reserved;
  return [
    tr(`${free} available`, `${free} vapaana`),
    reserved ? tr(`${reserved} reserved`, `${reserved} varattu`) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
export function favoriteCounts(data: Catalog, s: Session) {
  const count = (category: Category) =>
    data[category].filter(
      (item) =>
        s.favorites[category].includes(item.id) &&
        (category !== "wishes" || !s.unavailable.includes(item.id)),
    ).length;
  return {
    lists: count("lists"),
    wishes: count("wishes"),
    people: count("people"),
  };
}
export function defaultFavorite(counts: Record<Category, number>): Category {
  return (
    (["lists", "wishes", "people"] as const).find((key) => counts[key] > 0) ??
    "lists"
  );
}
export function showPicks(filters: Filters) {
  return (
    !filters.query.trim() &&
    !filters.owner &&
    !filters.available &&
    filters.order === "recent"
  );
}
export function results(
  data: Catalog,
  s: Session,
  scope: Scope,
  locale: string,
) {
  const category =
    scope === "favorites" && !s.choseFavoriteCategory
      ? defaultFavorite(favoriteCounts(data, s))
      : s.categories[scope];
  const filters = s.filters[scope][category];
  const entries = data[category].map((item) => {
    const list =
      "list" in item
        ? data.lists.find((l) => l.id === item.list)
        : "owner" in item
          ? item
          : undefined;
    const owner = list?.owner ?? item.id;
    const person = data.people.find((p) => p.id === owner);
    const available = (id: string) =>
      !s.reserved.includes(id) && !s.unavailable.includes(id);
    const reservable =
      owner !== "wishlist" &&
      ("price" in item
        ? available(item.id)
        : data.wishes.some(
            (w) =>
              (list
                ? w.list === list.id
                : data.lists.some(
                    (l) => l.id === w.list && l.owner === owner,
                  )) && available(w.id),
          ));
    return {
      keywords:
        "note" in item
          ? `${item.note} ${list?.name}`
          : "description" in item
            ? item.description
            : "",
      id: item.id,
      name: item.name,
      owner,
      person: person?.name,
      art: "art" in item ? item.art : undefined,
      price: "price" in item ? item.price : undefined,
      wishInfo: "price" in item ? wishSummary(item) : undefined,
      reservable,
    };
  });
  const query = filters.query.trim().toLocaleLowerCase(locale);
  const found = entries.filter(
    (item) =>
      (scope !== "favorites" || s.favorites[category].includes(item.id)) &&
      (category !== "wishes" ||
        (!s.unavailable.includes(item.id) &&
          (scope === "favorites" || !s.reserved.includes(item.id)))) &&
      !(
        scope === "browse" &&
        category === "lists" &&
        item.owner === "wishlist" &&
        showPicks(filters)
      ) &&
      (!filters.owner || item.owner === filters.owner) &&
      (!filters.available || item.reservable) &&
      `${item.name} @${item.owner} ${item.person ?? ""} ${item.keywords}`
        .toLocaleLowerCase(locale)
        .includes(query),
  );
  if (filters.order === "az")
    found.sort((a, b) => a.name.localeCompare(b.name, locale));
  else if (filters.order === "price")
    found.sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
  else if (scope === "favorites")
    found.sort(
      (a, b) =>
        s.favorites[category].indexOf(a.id) -
        s.favorites[category].indexOf(b.id),
    );
  return found;
}
