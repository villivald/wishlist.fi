import { notFound } from "next/navigation";

export { generateMetadata } from "@/components/not-found";

export default function UnknownPage() {
  notFound();
}
