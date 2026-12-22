import { Plain } from "../plain";
import d from "../design/directions/d4.module.css";
import p from "../plain.module.css";

// Terms and privacy in plain words. Every statement here describes what the code and the contract do today:
// change this page when they change.
export const metadata = { title: "Nest: terms and privacy", description: "What Nest does, what it stores and what it cannot do." };

export default function Terms() {
  return (
    <Plain open read>
      <header className={p.head}>
        <h1>Terms and privacy</h1>
        <p>Last changed 22 December 2026.</p>
      </header>
      <div className={`${d.card} ${p.doc}`}>

        <section aria-labelledby="t-what">
          <h2 id="t-what">What Nest is</h2>
          <p>Nest is software. You set a rule: how much of each USDC payment to keep, which stock tokens to buy with the rest, and the most to invest in a week. When USDC lands in your wallet on Base, Nest buys by that rule and the stock tokens arrive in the same wallet.</p>
          <p>Your wallet is a Base Account that only your passkey controls. Nest never holds your money or your passkey. It acts through one permission you sign, which lets Nest&apos;s contract take at most your weekly limit in USDC and spend it only on the stocks you picked, delivered only to your wallet.</p>
          <p>You can turn your rule off at any time, in Nest or from your own wallet. A buy that was already on its way when you turned it off can still complete.</p>
        </section>

        <section aria-labelledby="t-who">
          <h2 id="t-who">Who can use it</h2>
          <p>Nest is not available to US persons. Turning a rule on needs your statement that you are not a US person and not in the US, and visitors from the US are refused.</p>
          <p>You are responsible for following the law where you live, including tax on what you buy and sell.</p>
        </section>

        <section aria-labelledby="t-tokens">
          <h2 id="t-tokens">The stock tokens</h2>
          <p>The stock tokens are issued by Coinbase and follow the price of the shares. They are not the shares themselves. Holding them gives you no shareholder rights, such as voting.</p>
          <p>Nest is an independent project. It is not run, endorsed or sponsored by Coinbase, by Base, or by any company whose shares the tokens follow. Company names and logos only say which token is which.</p>
        </section>

        <section aria-labelledby="t-risk">
          <h2 id="t-risk">Risks</h2>
          <p>Nest is new software and has not been audited. Start with a small weekly limit.</p>
          <p>Stock token prices move, and you can lose money. Each buy is checked against a Chainlink price and refused if the pool&apos;s price is too far from it, but a buy is never guaranteed to happen or to get a particular price. When markets are closed, the check uses the last closing price with a wider allowance.</p>
          <p>Nest sells only if you allow it. If you sign sell limits, Nest&apos;s rebalancer may sell a stock token, within those limits, to bring your mix back to the weights you set, and the USDC goes back into your other picks. Without sell limits Nest only buys for you. To turn a stock back into USDC, open it under Your stocks and choose Sell. Your wallet signs a one-time order, for exactly those shares, for at least the USDC shown, paid only to your wallet, and good for an hour. Nest's server carries it out and pays the network fee; if the pool would pay less than that least amount, nothing is sold.</p>
          <p>Nothing here is investment advice. You choose the stocks and the split.</p>
        </section>

        <section aria-labelledby="t-cost">
          <h2 id="t-cost">Cost</h2>
          <p>Nest charges no fee and pays the network fee for each buy it makes; an agent you approve pays its own network fee. The trading pool takes its own fee as part of the price you get.</p>
        </section>

        <section aria-labelledby="t-privacy">
          <h2 id="t-privacy">What Nest stores</h2>
          <p>Nest does not need your name, email or phone number, and it sets no tracking cookies. Cloudflare, which serves the site, counts page visits for us without cookies (Cloudflare Web Analytics); Nest keeps no analytics of its own.</p>
          <p>For each account Nest keeps: your wallet address, the country your connection came from when you turned your rule on (used only to refuse US visitors), the time of your not-a-US-person statement, your rule, the permission you signed, the USDC payments that landed in your wallet with the address that sent them, and the buys and rebalances made for you. If you allow selling: the sell limits you signed. If you connect Telegram: the id of that chat, and which messages it was sent; disconnecting, or /stop in the chat, removes the chat id. If you put a name on your public pay link: that name, which Nest does not check, shown to anyone who opens the link or looks up your wallet address on Nest, until you remove it in the same place. For a private pay link: its payment address and a sealed copy of your wallet address and the link&apos;s secret, which only Nest&apos;s payout worker can open. For a sign-up gift claimed during the December 2026 giveaway, which has ended: which gift went to which wallet or private link, the Telegram chat that claimed it, and a salted one-way hash of the connection it came from.</p>
          <p>Your browser remembers which wallet you signed in with, so you stay signed in on that device. Signing out clears it.</p>
          <p>Payments and buys are public on Base, as every transaction there is. Nest also publishes recent buys at <a href="/api/pulse">/api/pulse</a>, each with a shortened wallet address and its transaction.</p>
          <p>Your passkey is handled by your device and by Base Account. Nest never sees it.</p>
        </section>
      </div>
    </Plain>
  );
}
