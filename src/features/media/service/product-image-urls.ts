import { Parser } from "htmlparser2";
import { publicRemoteUrl } from "./remote-resource";

const maxCandidates = 6;
const maxStructuredCandidates = 64;
const maxStructuredNodes = 4096;
const maxStructuredWork = 16_384;

const structuredImages = (
  text: string,
  images: Set<string>,
  spend: () => boolean,
) => {
  if (!spend()) return;
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    return;
  }
  const queue = [root];
  const references = new Map<string, Record<string, unknown>>();
  let graphWork = maxStructuredNodes;
  for (const value of queue) {
    if (!spend() || graphWork-- <= 0) break;
    if (!value || typeof value !== "object") continue;
    const node = value as Record<string, unknown>;
    if (typeof node["@id"] === "string" && (node.contentUrl || node.url))
      references.set(node["@id"], node);
    for (const key in node) {
      if (queue.length >= maxStructuredNodes || graphWork-- <= 0) break;
      if (!spend()) break;
      const child = node[key];
      if (child && typeof child === "object") queue.push(child);
    }
  }

  const visited = new Map<string, number>();
  const collect = (input: unknown, depth: number) => {
    if (depth > 4 || !spend()) return;
    if (typeof input === "string") {
      const reference = references.get(input);
      if (reference) {
        if ((visited.get(input) ?? Infinity) <= depth) return;
        visited.set(input, depth);
        collect(reference, depth + 1);
      } else if (!input.startsWith("#")) {
        const url = input.trim();
        if (url && url.length <= 2048) images.add(url);
      }
    } else if (Array.isArray(input)) {
      if (depth === 4) return;
      for (const item of input) {
        if (images.size >= maxStructuredCandidates || !spend()) break;
        collect(item, depth + 1);
      }
    } else if (input && typeof input === "object") {
      const image = input as Record<string, unknown>;
      collect(image.contentUrl ?? image.url ?? image["@id"], depth + 1);
    }
  };

  for (const value of queue) {
    if (images.size >= maxStructuredCandidates || !spend()) break;
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const node = value as Record<string, unknown>;
    const type = node["@type"];
    const types = Array.isArray(type) ? type : [type];
    for (const type of types) {
      if (!spend()) break;
      if (
        typeof type === "string" &&
        /(?:^|[/#])(Product|ProductGroup|Book)$/.test(type)
      ) {
        collect(node.image, 0);
        break;
      }
    }
  }
};

export const previewImageUrls = (html: string, pageUrl: URL) => {
  const openGraph: string[] = [];
  const twitter: string[] = [];
  const structured = new Set<string>();
  let structuredWork = maxStructuredWork;
  const spend = () => structuredWork-- > 0;
  const product: string[] = [];
  const linked: string[] = [];
  let json = "";
  let readingJson = false;
  let baseUrl: URL | undefined;
  const amazon =
    /(^|\.)amazon\.(de|com|co\.uk|fr|it|es|nl|se|pl|com\.be|ie)$/.test(
      pageUrl.hostname,
    );
  const parser = new Parser({
    onopentag(name, attributes) {
      if (name === "base" && attributes.href && !baseUrl) {
        try {
          baseUrl = publicRemoteUrl(attributes.href.trim(), pageUrl);
        } catch {
          /* Ignore unusable document bases. */
        }
      }
      if (name === "script") {
        readingJson =
          structuredWork > 0 &&
          structured.size < maxStructuredCandidates &&
          attributes.type?.toLowerCase() === "application/ld+json";
        json = "";
      }
      if (name === "meta" && attributes.content) {
        const property = (
          attributes.property ??
          attributes.name ??
          ""
        ).toLowerCase();
        if (
          ["og:image", "og:image:url", "og:image:secure_url"].includes(property)
        ) {
          openGraph.push(attributes.content);
        } else if (["twitter:image", "twitter:image:src"].includes(property)) {
          twitter.push(attributes.content);
        }
        if (attributes.itemprop?.split(/\s+/).includes("image"))
          product.push(attributes.content);
      }
      if (
        name === "link" &&
        attributes.rel?.split(/\s+/).includes("image_src") &&
        attributes.href
      ) {
        linked.push(attributes.href);
      }
      if (name === "img") {
        if (attributes.itemprop?.split(/\s+/).includes("image")) {
          product.push(attributes["data-src"] ?? attributes.src ?? "");
        }
        if (amazon && ["landingImage", "imgBlkFront"].includes(attributes.id)) {
          product.push(attributes["data-old-hires"] ?? "");
          try {
            const dynamic = JSON.parse(
              attributes["data-a-dynamic-image"] ?? "{}",
            );
            if (
              dynamic &&
              typeof dynamic === "object" &&
              !Array.isArray(dynamic)
            ) {
              product.push(...Object.keys(dynamic));
            }
          } catch {
            // Invalid optional image metadata does not invalidate the src fallback.
          }
          product.push(attributes.src ?? "");
        }
      }
    },
    ontext(text) {
      if (readingJson) json += text;
    },
    onclosetag(name) {
      if (name === "script" && readingJson) {
        structuredImages(json, structured, spend);
        readingJson = false;
      }
    },
  });
  parser.end(html);
  const urls = new Map<string, URL>();
  for (const candidates of [openGraph, structured, twitter, product, linked]) {
    for (const input of candidates) {
      try {
        if (!input.trim()) continue;
        const url = publicRemoteUrl(input.trim(), baseUrl ?? pageUrl);
        urls.set(url.href, url);
        if (urls.size === maxCandidates) return [...urls.values()];
      } catch {
        // Keep looking for usable candidates.
      }
    }
  }
  return [...urls.values()];
};
