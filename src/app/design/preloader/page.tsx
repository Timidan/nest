import { notFound } from "next/navigation";
import { Preloader } from "./view";

export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <Preloader />;
}
