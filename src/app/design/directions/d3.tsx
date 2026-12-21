"use client";

import { useState } from "react";
import { Public_Sans, Source_Serif_4 } from "next/font/google";
import NumberFlow from "@number-flow/react";
import { ArrowLeft, ArrowsDownUp, ChartPieSlice, House, LinkSimple, Minus, PaperPlaneTilt, Plus, SlidersHorizontal } from "@phosphor-icons/react";
import { CASH, COST, GAIN, HOLDINGS, IN_STOCKS, MARKET, ROWS, RULE, SAMPLE, TOTAL, bought, pct, shares, short, signed, signedPct, stock, units, usd, worth, type Row } from "./data";
import { Brand, Connect, Hint, Logo, PayInput, Seg, nameOf, useRule, type RuleState } from "./shared";
import s from "./d3.module.css";

// Direction 3, "Statement": the page reads like a bank statement. A menu down the left, every payment with its buys
// nested under it and the cash balance running down the right. Bigger jobs, like the rule, are pages of their own.
const serif = Source_Serif_4({ subsets: ["latin"], axes: ["opsz"], variable: "--c-serif" });
const sans = Public_Sans({ subsets: ["latin"], variable: "--c-sans" });
export const d3Theme = `${serif.variable} ${sans.variable} ${s.theme}`;

const money = { style: "currency", currency: "USD" } as const;
type Line = { key: string; date?: string; text: React.ReactNode; logo?: string; sub?: boolean; note?: boolean; in?: number; out?: number; bal?: number; state?: string };

/** Every row as statement lines, newest first: the event, then what it bought, each with the cash balance after it. */
function statement(rows: Row[]): Line[][] {
  let bal = rows[rows.length - 1].cashAfter - (rows[rows.length - 1].cash - bought(rows[rows.length - 1]));
  const groups: Line[][] = [];
  for (const r of [...rows].reverse()) {
    const g: Line[] = [], pending = r.state === "Investing";
    const buy = (verb: string) => r.buys.forEach((l) => g.push({ key: r.id + l.t, sub: true, logo: l.t, text: <>{verb} {nameOf(l.t)} <small>{units(l.units)} at {usd(stock(l.t).price)}</small></>, out: l.usd, bal: pending ? undefined : (bal -= l.usd), state: pending ? "Investing" : undefined }));
    if (r.kind === "payment" || r.kind === "deposit") {
      g.push({ key: r.id, date: r.date, text: <>{r.title}{r.via && <small>{r.via}</small>}</>, in: r.cash, bal: (bal += r.cash) });
      buy(pending ? "Buying" : "Bought");
      if (r.note) g.push({ key: r.id + "n", sub: true, note: true, text: r.note });
    } else if (r.kind === "agent") {
      g.push({ key: r.id, date: r.date, logo: "BANKR", text: <>{r.title} <small>{units(r.buys[0].units)} at {usd(stock(r.buys[0].t).price)}</small></>, out: bought(r), bal: (bal -= bought(r)) });
    } else if (r.kind === "rebalance") {
      g.push({ key: r.id, date: r.date, text: <>Rebalanced<small>Weekly, back to your mix</small></> });
      g.push({ key: r.id + "s", sub: true, logo: r.sold!.t, text: <>Sold {nameOf(r.sold!.t)} <small>{units(r.sold!.units)} at {usd(stock(r.sold!.t).price)}</small></>, in: r.sold!.usd, bal: (bal += r.sold!.usd) });
      buy("Bought");
    } else if (r.kind === "sale") {
      g.push({ key: r.id, date: r.date, logo: r.sold!.t, text: <>{r.title} <small>{units(r.sold!.units)} at {usd(stock(r.sold!.t).price)}</small></>, in: r.cash, bal: (bal += r.cash) });
    } else {
      g.push({ key: r.id, date: r.date, text: r.title, out: -r.cash, bal: (bal += r.cash) });
    }
    groups.unshift(g);
  }
  return groups;
}
const GROUPS = statement(ROWS);

type Page = "overview" | "transactions" | "rule";
const MENU = [["overview", "Overview", House], ["transactions", "Transactions", ArrowsDownUp], ["portfolio", "Portfolio", ChartPieSlice], ["rule", "Auto-invest", SlidersHorizontal], ["links", "Pay links", LinkSimple]] as const;

function Lines({ groups }: { groups: Line[][] }) {
  return (
    <div className={s.lines}>
      <div className={s.linesHead} aria-hidden><span>Date</span><span>Description</span><span>Money in</span><span>Money out</span><span><Hint label="Your USDC balance after each line.">Cash balance</Hint></span></div>
      {groups.map((g) => (
        <div key={g[0].key} className={s.group}>
          {g.map((l) => (
            <div key={l.key} className={s.line} data-sub={l.sub || undefined} data-note={l.note || undefined}>
              <span className={s.date}>{l.date}</span>
              <span className={s.desc}>{l.logo && <Logo t={l.logo} size={20} />}<span>{l.text}</span></span>
              <span className={s.in}>{l.in ? usd(l.in) : ""}</span>
              <span className={s.out}>{l.out ? usd(l.out) : ""}</span>
              <span className={s.bal}>{l.state ? <i className={s.pending}>{l.state}</i> : l.bal !== undefined ? usd(l.bal) : ""}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function Mandate({ onEdit }: { onEdit: () => void }) {
  return (
    <aside className={s.mandate} aria-labelledby="c-rule">
      <div className={s.mandateHead}><h2 id="c-rule">Auto-invest</h2><span className={s.onWord}>On</span></div>
      <p className={s.mandateSplit}>Keep <b>{RULE.keep}%</b>, invest <b>{100 - RULE.keep}%</b></p>
      <ul className={s.mandatePicks}>
        {shares(RULE.weights).map((p) => <li key={p.t}><Logo t={p.t} size={20} /><span title={stock(p.t).full}>{nameOf(p.t)}</span><b>{pct(p.share, 0)}</b></li>)}
      </ul>
      <dl className={s.mandateFacts}>
        <div><dt><Hint label="The most Nest may invest in a week. Coinbase's spend permission enforces it on Base.">This week</Hint></dt><dd>{usd(RULE.used, 0)} of {usd(RULE.limit, 0)}</dd></div>
        <div><dt><Hint label="The rule stops by itself on this date unless you renew it.">Valid until</Hint></dt><dd>{RULE.until}</dd></div>
        <div><dt><Logo t="BANKR" size={16} />Bankr agent</dt><dd>Can invest</dd></div>
        <div><dt><Logo t="TELEGRAM" size={16} />Telegram alerts</dt><dd>On</dd></div>
      </dl>
      <button className={s.btn} onClick={onEdit}>Change rule</button>
    </aside>
  );
}

function Overview({ go }: { go: (p: Page) => void }) {
  return (
    <>
      <section className={s.balance} aria-label="Your account">
        <div>
          <p className={s.label}>Balance</p>
          <p className={s.figure}>{usd(TOTAL)}</p>
          <p className={s.sub}><Logo t="USDC" size={16} /><Hint label="USDC in your wallet on Base. Yours to send or spend at any time.">Cash</Hint> {usd(CASH)} · Stocks {usd(IN_STOCKS)} · <span className={s.gain}>{signed(GAIN)} ({signedPct((GAIN / COST) * 100)})</span></p>
        </div>
        <div className={s.actions}>
          <button className={`${s.btn} ${s.primary}`}><Plus size={16} weight="bold" aria-hidden />Add money</button>
          <button className={s.btn}><PaperPlaneTilt size={16} aria-hidden />Send</button>
        </div>
      </section>
      <div className={s.cols}>
        <section aria-labelledby="c-tx" className={s.tx}>
          <div className={s.secHead}><h2 id="c-tx">Transactions</h2><button className={s.linkBtn} onClick={() => go("transactions")}>All 31</button></div>
          <Lines groups={GROUPS.slice(0, 4)} />
        </section>
        <div className={s.side}>
          <Mandate onEdit={() => go("rule")} />
          <section className={s.holdings} aria-labelledby="c-port">
            <div className={s.secHead}><h2 id="c-port">Portfolio</h2></div>
            <ul>
              {HOLDINGS.map((h) => {
                const g = h.cost ? ((worth(h) - h.cost) / h.cost) * 100 : null;
                return <li key={h.t}><Logo t={h.t} size={20} /><span title={stock(h.t).full}>{nameOf(h.t)}</span><b>{usd(worth(h))}</b>{g === null ? <small><Hint label="Sent in from another wallet, so there is no purchase price.">No cost</Hint></small> : <small data-up={g >= 0 || undefined} data-down={g < 0 || undefined}>{signedPct(g)}</small>}</li>;
              })}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}

/** The rule as a page of its own: the form on the left, and on the right the lines a payment would add to your statement. */
function RulePage({ rule, back, landing }: { rule: RuleState; back?: () => void; landing?: boolean }) {
  const { plan } = rule;
  let bal = landing ? 0 : CASH;
  return (
    <div className={s.rulePage}>
      {back && <button className={s.linkBtn} onClick={back}><ArrowLeft size={14} aria-hidden />Overview</button>}
      {!landing && <h1 className={s.pageTitle}>Auto-invest</h1>}
      <div className={s.ruleCols}>
        <form className={s.form} onSubmit={(e) => e.preventDefault()}>
          <fieldset>
            <legend>Split</legend>
            <div className={s.splitRow}><span>Keep <b>{rule.keep}%</b> as USDC</span><span>Invest <b>{100 - rule.keep}%</b></span></div>
            <input type="range" min={20} max={95} step={5} value={rule.keep} onChange={(e) => rule.setKeep(Number(e.target.value))} aria-label="Share of each payment kept as USDC" style={{ "--v": `${((rule.keep - 20) / 75) * 100}%` } as React.CSSProperties} />
          </fieldset>
          <fieldset>
            <legend>Stocks</legend>
            <ul className={s.stocks}>
              {MARKET.map((m) => {
                const w = rule.weights[m.t];
                return (
                  <li key={m.t} data-on={!!w || undefined}>
                    <label><input type="checkbox" checked={!!w} onChange={() => rule.toggle(m.t)} /><Logo t={m.t} size={22} /><span title={m.full}>{m.name}</span></label>
                    {w ? (
                      <span className={s.stepper} role="group" aria-label={`${m.name} weight`}>
                        <button type="button" onClick={() => rule.weigh(m.t, -1)} disabled={w <= 1} aria-label="Less"><Minus size={11} weight="bold" aria-hidden /></button>
                        <output>{pct(shares(rule.weights).find((x) => x.t === m.t)!.share, 0)}</output>
                        <button type="button" onClick={() => rule.weigh(m.t, 1)} disabled={w >= 10} aria-label="More"><Plus size={11} weight="bold" aria-hidden /></button>
                      </span>
                    ) : <span className={s.price}>{usd(m.price)}</span>}
                  </li>
                );
              })}
            </ul>
          </fieldset>
          <fieldset>
            <legend>Limits</legend>
            <div className={s.limitRow}><Hint label="The most Nest may invest in a week. Coinbase's spend permission enforces it on Base.">Most per week</Hint><Seg label="Weekly limit" value={rule.limit} onChange={rule.setLimit} options={[[250, "$250"], [500, "$500"], [1000, "$1,000"]]} /></div>
            {!landing && <div className={s.limitRow}><Hint label="The rule stops by itself on this date unless you renew it.">Valid until</Hint><span>{RULE.until}</span></div>}
          </fieldset>
        </form>
        <aside className={s.effect} aria-label="What a payment does">
          <p className={s.effectHead}>When <PayInput value={rule.pay} onChange={rule.setPay} label="Payment to try, in dollars" className={s.effectPay} /> lands</p>
          <div className={s.effectLines}>
            <div><span>Payment in</span><b><NumberFlow value={rule.pay} locales="en-US" format={money} /></b><i>{usd((bal += rule.pay))}</i></div>
            {plan.legs.map((l) => <div key={l.t} data-sub><span><Logo t={l.t} size={18} />Bought {nameOf(l.t)}</span><b>−<NumberFlow value={l.usd} locales="en-US" format={money} /></b><i>{usd((bal -= l.usd))}</i></div>)}
            <div className={s.effectTotal}><span>Kept as USDC</span><b><NumberFlow value={plan.kept} locales="en-US" format={money} /></b><i /></div>
          </div>
          {plan.capped && <p className={s.fine}>The weekly limit has {usd(rule.room, 0)} left, so the rest of this payment&rsquo;s share stays as USDC.</p>}
          {landing ? <Connect theme={d3Theme} className={`${s.btn} ${s.primary} ${s.wide}`}>Connect wallet to turn it on</Connect>
            : <><button className={`${s.btn} ${s.primary} ${s.wide}`} disabled={!rule.changed}>Save and sign</button><p className={s.fine}>One signature in your wallet. No gas.</p></>}
        </aside>
      </div>
    </div>
  );
}

function AppShell() {
  const [page, setPage] = useState<Page>("overview");
  const rule = useRule(RULE.limit - RULE.used);
  const go = (p: Page) => { setPage(p); scrollTo({ top: 0 }); };
  return (
    <div className={s.shell}>
      <nav className={s.menu} aria-label="Main">
        <Brand />
        <ul>
          {MENU.map(([id, label, Icon]) => {
            const real = id === "overview" || id === "transactions" || id === "rule";
            return <li key={id}><button aria-current={page === id ? "page" : undefined} onClick={() => real && go(id as Page)}><Icon size={18} weight={page === id ? "fill" : "regular"} aria-hidden />{label}</button></li>;
          })}
        </ul>
        <div className={s.menuFoot}>
          <span className={s.net}><Logo t="BASE" size={16} />Base</span>
          <Hint label="A sample account with example figures. Connect a wallet to see your own."><span>Sample account</span></Hint>
          <Connect theme={d3Theme} className={`${s.btn} ${s.primary} ${s.wide}`}>Connect wallet</Connect>
        </div>
      </nav>
      <main className={s.canvas}>
        {page === "overview" && <Overview go={go} />}
        {page === "transactions" && <><h1 className={s.pageTitle}>Transactions</h1><Lines groups={GROUPS} /></>}
        {page === "rule" && <RulePage rule={rule} back={() => go("overview")} />}
      </main>
    </div>
  );
}

function Landing() {
  const rule = useRule();
  return (
    <>
      <header className={s.top}><Brand /><nav aria-label="Main"><a href="#how">How it works</a><a href="#stocks">Stocks</a><a href="#safety">Safety</a></nav><span className={s.net}><Logo t="BASE" size={16} />Base</span><Connect theme={d3Theme} className={`${s.btn} ${s.primary}`}>Connect wallet</Connect></header>
      <main className={s.landing}>
        <section className={s.hero}>
          <h1>Your pay lands here and invests itself.</h1>
          <p>Get paid in USDC on Base. Part of every payment buys the stocks you pick, straight into your own wallet.</p>
        </section>
        <section className={s.try} aria-label="Try it with your own pay"><RulePage rule={rule} landing /></section>
        <ul className={s.with}>
          <li><Logo t="BASE" size={18} />Runs on Base</li>
          <li><Logo t="COINBASE" size={18} />Stock tokens by Coinbase</li>
          <li><Logo t="AERODROME" size={18} />Swaps on Aerodrome</li>
          <li><Logo t="CHAINLINK" size={18} />Prices from Chainlink</li>
        </ul>
      </main>
    </>
  );
}

export function D3({ view }: { view: "app" | "landing" }) {
  return (
    <div className={`${d3Theme} ${s.page}`}>
      {view === "app" ? <AppShell /> : <Landing />}
      <p className={s.foot}>Sample account {short(SAMPLE)} · example figures</p>
    </div>
  );
}
