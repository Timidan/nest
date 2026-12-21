import { notFound, redirect } from "next/navigation";

// The design pages show Nest's brand and screens with example figures. They are a working tool for development only:
// on the live site this address does not exist, so nothing made up is ever served to a visitor.
export default function Design() {
  if (process.env.NODE_ENV === "production") notFound();
  redirect("/design/directions");
}
