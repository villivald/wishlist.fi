# Homepage archive artwork

All artwork is locally hosted WebP. The server selects one of three hero prints
when it renders the homepage. The choice stays stable through hydration.
Consecutive renders can select the same print, and cached navigations can reuse
the previous response.

The same selection is available before and after sign-in. Account actions depend
on the user's verification state.

## List and wish cards

The website and iPhone use the same local files for decorative artwork when a card has no usable image. Classic lists use Bizzarria Citrus, Redon’s bouquet or Wirt’s tulips. Wishes use the Shin-Bijutsukai print or the Childhood hero crop. See the [shared selection](../../../src/components/cards/wish-tones.ts). The credits below cover these uses too.

## Hero artwork

| File                           | Work                                                                                                                                                                | Print edge      |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `hero-childhood-print.webp`    | Hilma af Klint, [_The Ten Largest, No. 2, Childhood_ (1907)](https://commons.wikimedia.org/wiki/File:Hilma_af_Klint_-_The_Ten_Largest_No._2_-_Childhood_-_1907.jpg) | Cornflower blue |
| `hero-macke-fashion-shop.webp` | August Macke, [_Fashion Shop_ (1913)](https://commons.wikimedia.org/wiki/File:August_Macke_033.jpg)                                                                 | Terracotta      |
| `hero-bizzarria-citrus.webp`   | Risso and Poiteau, [_Bizzarria Citrus_](https://commons.wikimedia.org/wiki/File:Bigaradier_bizarrerie_Risso_Poiteau.jpg)                                            | Moss green      |

Each print is cropped to 800 × 1000. The edge uses a lighter shade in dark mode.
Only the selected print is preloaded. The About page also lists the credits.

## Earlier homepage crops

| File                             | Work                                                                                                        | Use                                              |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `hero-hilma-childhood.webp`      | Hilma af Klint, _The Ten Largest, No. 2, Childhood_ (1907), linked above                                    | Illustration on the empty first page of My lists |
| `hero-redon-flowers.webp`        | Odilon Redon, [_Bouquet of Flowers_ (c. 1900–1905)](https://www.metmuseum.org/art/collection/search/437379) | Source for local Google Ads asset generators     |
| `hero-shin-bijutsukai-0089.webp` | [_Shin-Bijutsukai_, plate 0089 (1902)](https://publicdomainreview.org/collection/japanese-designs-1902/)    | Archived homepage artwork                        |

## Example wishlist

Three 1000 × 750 images use landscape crops in wide rows and square thumbnails
on narrow screens.

| File                         | Work / source                                                                                                                                        |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `peto-books.webp`            | John Frederick Peto, _Take Your Choice_ (1885), [National Gallery of Art](https://www.nga.gov/artworks/126162-take-your-choice)                      |
| `causey-cup-and-saucer.webp` | C02: Lillian Causey, _Cup and Saucer_ (c. 1936), [National Gallery of Art](https://www.nga.gov/artworks/19484-cup-and-saucer)                        |
| `wirt-tulips.webp`           | T01: Mrs. E. W. Wirt, _Bouquet of Tulips, from Flora's Dictionary_ (1838), [Minneapolis Institute of Art](https://collections.artsmia.org/art/73805) |

Discovered through [Arkivism](https://arkivism.com/explore) on 14 November 2026.
The NGA media is public domain / CC0; the tulip lithograph is labelled public
domain by the archive. Credits appear on the app's About page.

Original example-card source images:

- Books: https://api.nga.gov/iiif/3801b5c4-2b72-451b-b29a-fc081ee1baec/full/max/0/default.jpg
- C02: https://api.nga.gov/iiif/dedcef3d-4dbd-4184-a131-50985bb5e870/full/max/0/default.jpg
- T01: https://img.artsmia.org/web_objects_cache/073000/800/00/73805/mia_2019664_full.jpg

T01 starts at 5% from the left and 12.5% from the top, taking 90% of the source
width and a height corresponding to a 4:3 crop. This reproduces the approved
balanced-blooms framing. Books and C02 use centred 4:3 crops. Colours are
unmodified; all three are encoded at quality 85.
