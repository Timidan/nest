import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Directions } from "./directions";

export const metadata: Metadata = { title: "Nest: design directions" };

// Three directions for Nest's app and landing page, side by side with example figures. Like the rest of the design
// gallery this is a development tool: on the live site the address does not exist.
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <Directions />;
}
