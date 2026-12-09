import type { Metadata } from "next";
import { Home } from "../home";

export const metadata: Metadata = { title: "Your Nest" };

// The app: your account once a wallet is connected, a Connect wallet prompt until then.
export default function AppPage() {
  return <Home area="app" />;
}
