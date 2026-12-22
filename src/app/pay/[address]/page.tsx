import type { Metadata } from "next";
import { getAddress, isAddress } from "viem";
import { encode } from "uqr";
import { LinkBreak } from "@phosphor-icons/react/dist/ssr";
import { getDb } from "@/lib/db";
import { Plain } from "../../plain";
import { PayForm } from "./pay-form";
import d from "../../design/directions/d4.module.css";
import p from "../../plain.module.css";

// A Nest pay link: anyone with a Base Account pays USDC straight into a Nest account, which its rule then invests.
// Only addresses that have set up Nest get a pay button, so this is never a pay-anyone page on our domain.
// A private pay link is a client's own box address instead: the page never names the wallet behind it.
export const dynamic = "force-dynamic";
// A pay link carries a wallet address, so search engines are told not to list it. In a chat its preview is read by whoever
// pays, so it says that, without the site's card, which speaks to the person who gets paid.
const words = { title: "Pay with Nest", description: "Pay in USDC on Base." };
export const metadata: Metadata = { ...words, robots: { index: false, follow: false }, openGraph: { ...words, siteName: "Nest", images: [] }, twitter: { card: "summary", images: [] } };

/** The address alone as a QR code (no payment URI: an exchange app reading one can take the token's address for the
 * recipient's). One path of unit squares, drawn by the page. */
function qrOf(address: string) {
  const { size, data } = encode(address, { border: 0, ecc: "M" });
  return { size, path: data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join("") };
}

/** The amount in the link, in dollars; 0 when it has none that can be paid. */
const askedIn = (amount: unknown) => (typeof amount === "string" && /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) >= 0.01 ? Number(amount) : 0);

export default async function Pay({ params, searchParams }: { params: Promise<{ address: string }>; searchParams: Promise<{ amount?: string | string[] }> }) {
  const to = (await params).address.toLowerCase();
  const { amount } = await searchParams;
  const db = getDb();
  const account = isAddress(to) && !!db.prepare("SELECT 1 FROM accounts WHERE address = ?").get(to);
  const box = !account && isAddress(to) && !!db.prepare("SELECT 1 FROM boxes WHERE box = ? AND ok > ?").get(to, Date.now() - 3_600_000);
  if (account || box) {
    const name = account ? (db.prepare("SELECT name FROM names WHERE account = ?").get(to) as { name: string } | undefined)?.name ?? "" : ""; // set by the owner's own wallet (/api/name)
    return <PayForm to={getAddress(to)} name={name} hidden={box} asked={askedIn(amount)} qr={qrOf(getAddress(to))} />;
  }
  return (
    <Plain>
      <section className={`${d.card} ${p.box}`} aria-labelledby="pay-title">
        <span className={p.well}><LinkBreak size={24} aria-hidden /></span>
        <h1 className={p.title} id="pay-title">This pay link does not work</h1>
        <p className={p.line}>No Nest account uses this address. Ask for a new link.</p>
      </section>
    </Plain>
  );
}
