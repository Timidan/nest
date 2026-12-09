import { redirect } from "next/navigation";

// Gifts no longer use links: every new Nest wallet claims in the app. An old link goes there.
export default function GiftPage() {
  redirect("/app");
}
