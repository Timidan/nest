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
// A pay link carries a wallet address, so search engines are told not to list it.
export const metadata = { title: "Pay with Nest", description: "Pay USDC on Base into a Nest account.", robots: { index: false, follow: false } };

/** The address alone as a QR code (no payment URI: an exchange app reading one can take the token's address for the
 * recipient's). One path of unit squares, drawn by the page. */
function qrOf(address: string) {
  const { size, data } = encode(address, { border: 0, ecc: "M" });
  return { size, path: data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join("") };
}

export default async function Pay({ params, searchParams }: { params: Promise<{ address: string }>; searchParams: Promise<{ amount?: string }> }) {
  const to = (await params).address.toLowerCase();
  const { amount } = await searchParams;
  const db = getDb();
  const account = isAddress(to) && !!db.prepare("SELECT 1 FROM accounts WHERE address = ?").get(to);
  const box = !account && isAddress(to) && !!db.prepare("SELECT 1 FROM boxes WHERE box = ? AND ok > ?").get(to, Date.now() - 3_600_000);
  return (
    <Plain open>
      {account || box ? <PayForm to={getAddress(to)} amount={amount} qr={qrOf(getAddress(to))} /> : (
        <section className={`${d.card} ${p.box}`} aria-labelledby="pay-title">
          <span className={p.well}><LinkBreak size={24} aria-hidden /></span>
          <h1 className={p.title} id="pay-title">This pay link does not work</h1>
          <p className={p.line}>No Nest account uses this address. Ask for a new link.</p>
        </section>
      )}
    </Plain>
  );
}
