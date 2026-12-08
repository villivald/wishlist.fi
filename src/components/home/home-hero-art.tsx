import Image from "next/image";
import type { CSSProperties } from "react";
import styles from "./home.module.css";
import type { homeHeroArtworks } from "./home-hero-artworks";

export function HomeHeroArt({
  artwork,
}: {
  artwork: (typeof homeHeroArtworks)[number];
}) {
  return (
    <div
      className={styles["hero-art"]}
      data-hero-artwork={artwork.id}
      style={
        {
          "--print-edge": artwork.edge,
          "--print-edge-dark": artwork.darkEdge,
        } as CSSProperties
      }
      aria-hidden="true"
    >
      <div className={styles["artwork-sheet"]}>
        <Image
          className={styles["hero-art-image"]}
          src={artwork.image}
          width={800}
          height={1000}
          sizes="(max-width: 760px) 25vw, (max-width: 1400px) 22vw, 304px"
          alt=""
          preload
        />
      </div>
    </div>
  );
}
