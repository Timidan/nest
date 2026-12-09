import { notFound } from "next/navigation";
import Gallery from "./gallery";

// The design gallery shows Nest's parts filled with example figures and simulated signing. It is a working tool for
// development only: on the live site this address does not exist, so nothing made up is ever served to a visitor.
export default function Design() {
  if (process.env.NODE_ENV === "production") notFound();
  return <Gallery />;
}
