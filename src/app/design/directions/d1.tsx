"use client";

import { useEffect, useRef, useState } from "react";
import { Hanken_Grotesk, Red_Hat_Mono } from "next/font/google";
import NumberFlow from "@number-flow/react";
import { ArrowDownLeft, ArrowRight, ArrowSquareOut, ArrowsLeftRight, CaretRight, ChartPieSlice, House, LinkSimple, Minus, PaperPlaneTilt, Plus, Receipt, TrendUp, X } from "@phosphor-icons/react";
import { CASH, COST, GAIN, HOLDINGS, IN_STOCKS, MARKET, ROWS, RULE, SAMPLE, TOTAL, bought, pct, shares, short, signed, signedPct, stock, units, usd, worth, type Row } from "./data";
import { Brand, Connect, Hint, Logo, PayInput, Seg, nameOf, useRule, type RuleState } from "./shared";
import s from "./d1.module.css";

// Direction 1, "Payment account": the page is the account your pay lands in. One column: what you can spend, the rule
// as one bar, then every payment as a line you can open. Details and the rule editor open in a panel on the right.
const sans = Hanken_Grotesk({ subsets: ["latin"], variable: "--a-sans" });
const mono = Red_Hat_Mono({ subsets: ["latin"], variable: "--a-mono" });
export const d1Theme = `${sans.variable} ${mono.variable} ${s.theme}`;

const ORDERED = [...MARKET].sort((a, b) => (RULE.weights[b.t] ?? 0) - (RULE.weights[a.t] ?? 0)); // the rule's own picks first, in a fixed order
const ICON = { payment: ArrowDownLeft, deposit: Plus, agent: Receipt, rebalance: ArrowsLeftRight, sale: TrendUp, sent: PaperPlaneTilt } as const;

function Header({ landing }: { landing?: boolean }) {
  return (
    <header className={s.header}>
      <div className={s.headerIn}>
        <Brand />
        <nav aria-label="Main" className={s.nav}>
          {landing ? <><a href="#how">How it works</a><a href="#stocks">Stocks</a><a href="#safety">Safety</a></>
            : <><a href="#home" aria-current="page">Home</a><a href="#portfolio">Portfolio</a><a href="#links">Pay links</a></>}
        </nav>
        <div className={s.headerRight}>
          <span className={s.net}><Logo t="BASE" size={16} />Base</span>
          {!landing && <Hint label={<>A sample account with example figures. Connect a wallet to see your own.</>}><span className={s.sample}>Sample account</span></Hint>}
          <Connect theme={d1Theme} className={`${s.btn} ${s.primary} ${s.small}`}>Connect wallet</Connect>
        </div>
      </div>
    </header>
  );
}

/** The rule as one bar: the kept part, then each stock's part of the invested share. Each segment answers on hover. */
function RuleBar({ keep, weights, pay, tall }: { keep: number; weights: Record<string, number>; pay: number; tall?: boolean }) {
  const parts = shares(weights);
  return (
    <div className={`${s.bar} ${tall ? s.barTall : ""}`} role="img" aria-label={`Keep ${keep}%, invest ${100 - keep}% into ${parts.map((p) => nameOf(p.t)).join(", ")}`}>
      <Hint plain className={s.barKept} style={{ flexGrow: keep }} label={<>Kept as USDC: {usd((pay * keep) / 100)} of a {usd(pay, 0)} payment</>} />
      {parts.map((p) => (
        <Hint plain key={p.t} className={s.barLeg} style={{ flexGrow: ((100 - keep) * p.share) / 100 }} label={<>{nameOf(p.t)}: {usd((pay * (100 - keep) * p.share) / 1e4)} of a {usd(pay, 0)} payment</>} />
      ))}
    </div>
  );
}

function RuleStrip({ onEdit }: { onEdit: () => void }) {
  const parts = shares(RULE.weights);
  return (
    <section className={s.strip} aria-labelledby="a-rule">
      <div className={s.stripHead}>
        <h2 id="a-rule">Auto-invest <span className={s.on}>On</span></h2>
        <button className={`${s.btn} ${s.small}`} onClick={onEdit}>Edit rule</button>
      </div>
      <RuleBar keep={RULE.keep} weights={RULE.weights} pay={1500} />
      <div className={s.stripLegend}>
        <span className={s.legendKept}>Keep {RULE.keep}% as USDC</span>
        <span className={s.legendInv}>Invest {100 - RULE.keep}% in
          <span className={s.legendLogos}>{parts.map((p) => <Hint plain key={p.t} label={<>{stock(p.t).full}: {pct(p.share, 0)} of the invested share</>}><Logo t={p.t} size={20} /></Hint>)}</span>
        </span>
        <span className={s.week}>
          <Hint label={<>The most Nest may invest in a week. Coinbase&rsquo;s spend permission enforces it on Base.</>}>This week</Hint>
          <span className={s.meter} aria-hidden><i style={{ width: `${(RULE.used / RULE.limit) * 100}%` }} /></span>
          <b>{usd(RULE.used, 0)}</b> of {usd(RULE.limit, 0)}
        </span>
        <span className={s.until}><Hint label="The rule stops by itself on this date unless you renew it.">Until</Hint> {RULE.until}</span>
      </div>
    </section>
  );
}

function ActivityRow({ r, open, onOpen }: { r: Row; open: boolean; onOpen: () => void }) {
  const Icon = ICON[r.kind];
  const invested = bought(r);
  return (
    <li>
      <button className={s.row} aria-expanded={open} onClick={onOpen}>
        <span className={s.rowDate}>{r.date}</span>
        <span className={s.rowIcon} aria-hidden>{r.kind === "agent" ? <Logo t="BANKR" size={18} /> : <Icon size={16} />}</span>
        <span className={s.rowTitle}>{r.title}</span>
        <span className={s.rowBuys}>
          {(r.kind === "payment" || r.kind === "deposit" || r.kind === "agent") && invested > 0 && <>
            <span className={s.rowLogos}>{r.buys.map((l) => <Logo key={l.t} t={l.t} size={18} />)}</span>
            <span className={s.rowInv}>{usd(invested)} {r.state === "Investing" ? "being invested" : "invested"}</span>
          </>}
          {r.kind === "rebalance" && r.sold && <>
            <Logo t={r.sold.t} size={18} /><ArrowRight size={12} aria-hidden /><span className={s.rowLogos}>{r.buys.map((l) => <Logo key={l.t} t={l.t} size={18} />)}</span>
            <span className={s.rowInv}>{usd(r.sold.usd)} moved</span>
          </>}
          {r.kind === "sale" && r.sold && <><Logo t={r.sold.t} size={18} /><span className={s.rowInv}>{units(r.sold.units)} tokens sold</span></>}
          {r.state === "Kept" && <span className={s.rowInv}>Kept in full</span>}
        </span>
        <span className={s.rowState} data-state={r.state}>{r.state}</span>
        <span className={s.rowAmt} data-in={r.cash > 0 || undefined}>{r.kind === "agent" || r.kind === "rebalance" ? "" : signed(r.cash)}</span>
        <CaretRight className={s.rowCaret} size={14} aria-hidden />
      </button>
    </li>
  );
}

/** Where every dollar of one payment went: the itemised lines, then the checks. */
function Details({ r }: { r: Row }) {
  const invested = bought(r), kept = r.cash - invested;
  return (
    <>
      <div className={s.detailTop}>
        <p className={s.detailAmt}>{r.cash ? signed(r.cash) : usd(invested)}</p>
        <p className={s.detailMeta}>{r.date} 2026, {r.time} UTC{r.via ? ` · ${r.via}` : ""} · <span data-state={r.state} className={s.rowState}>{r.state}</span></p>
      </div>
      <dl className={s.lines}>
        {r.sold && <div><dt><Logo t={r.sold.t} size={20} />Sold {nameOf(r.sold.t)}<small>{units(r.sold.units)} at {usd(stock(r.sold.t).price)}</small></dt><dd>{usd(r.sold.usd)}</dd></div>}
        {(r.kind === "payment" || r.kind === "deposit") && <div className={s.lineHead}><dt>Kept as USDC</dt><dd>{usd(kept)}</dd></div>}
        {r.buys.length > 0 && r.kind !== "rebalance" && r.kind !== "agent" && <div className={s.lineHead}><dt>Invested</dt><dd>{usd(invested)}</dd></div>}
        {r.buys.map((l) => (
          <div key={l.t} className={r.kind === "rebalance" || r.kind === "agent" ? undefined : s.lineSub}>
            <dt><Logo t={l.t} size={20} />{r.kind === "rebalance" || r.kind === "agent" ? `Bought ${nameOf(l.t)}` : nameOf(l.t)}<small>{units(l.units)} at {usd(stock(l.t).price)}</small></dt><dd>{usd(l.usd)}</dd>
          </div>
        ))}
        {r.kind === "sent" && <div><dt>Sent as USDC</dt><dd>{usd(-r.cash)}</dd></div>}
      </dl>
      {r.note && <p className={s.note}>{r.note}</p>}
      <dl className={s.checks}>
        {r.premium !== undefined && <div><dt><Hint label="Each buy and sale is held to the Chainlink price. Nest's contract refuses a buy more than 3% above it.">Price check</Hint></dt><dd>{pct(r.premium, 2)} from the Chainlink price</dd></div>}
        {r.took && <div><dt>Time to invest</dt><dd>{r.took} after it landed</dd></div>}
        {r.kind !== "sent" && <div><dt>Network fee</dt><dd>{r.kind === "agent" ? "Paid by Bankr" : "Paid by Nest"}</dd></div>}
        <div><dt>USDC after this</dt><dd>{usd(r.cashAfter)}</dd></div>
      </dl>
      <a className={s.link} href="#tx">View on Basescan <ArrowSquareOut size={14} aria-hidden /></a>
    </>
  );
}

/** The rule editor: the split, a payment to try it on, the stocks and their weights, the weekly limit. */
function RuleEditor({ rule, landing }: { rule: RuleState; landing?: boolean }) {
  const { plan } = rule;
  return (
    <div className={s.editor}>
      <div className={s.try}>
        <span>If <PayInput value={rule.pay} onChange={rule.setPay} label="Payment to try, in dollars" className={s.tryInput} /> lands</span>
        <RuleBar keep={rule.keep} weights={rule.weights} pay={rule.pay} tall />
        <div className={s.tryOut}>
          <div><span>Kept as USDC</span><b><NumberFlow value={plan.kept} locales="en-US" format={{ style: "currency", currency: "USD" }} /></b></div>
          <div><span>Invested</span><b className={s.inv}><NumberFlow value={plan.invest} locales="en-US" format={{ style: "currency", currency: "USD" }} /></b></div>
        </div>
        {plan.capped && <p className={s.note}>The weekly limit has {usd(rule.room, 0)} left, so the rest of this payment&rsquo;s share stays as USDC.</p>}
      </div>
      <label className={s.slider}>
        <span><span>Keep {rule.keep}%</span><span className={s.inv}>Invest {100 - rule.keep}%</span></span>
        <input type="range" min={20} max={95} step={5} value={rule.keep} onChange={(e) => rule.setKeep(Number(e.target.value))} aria-label="Share of each payment kept as USDC" style={{ "--v": `${((rule.keep - 20) / 75) * 100}%` } as React.CSSProperties} />
      </label>
      <fieldset className={s.picks}>
        <legend>Stocks</legend>
        <ul>
          {ORDERED.map((m) => {
            const w = rule.weights[m.t], leg = plan.legs.find((l) => l.t === m.t);
            return (
              <li key={m.t} data-on={!!w || undefined}>
                <label><input type="checkbox" checked={!!w} onChange={() => rule.toggle(m.t)} /><Logo t={m.t} size={24} /><span title={m.full}>{m.name}</span></label>
                {w ? <>
                  <span className={s.pickUsd}>{leg ? usd(leg.usd) : ""}</span>
                  <span className={s.stepper} role="group" aria-label={`${m.name} weight`}>
                    <button type="button" onClick={() => rule.weigh(m.t, -1)} disabled={w <= 1} aria-label="Less"><Minus size={12} weight="bold" aria-hidden /></button>
                    <output>{w}</output>
                    <button type="button" onClick={() => rule.weigh(m.t, 1)} disabled={w >= 10} aria-label="More"><Plus size={12} weight="bold" aria-hidden /></button>
                  </span>
                </> : <span className={s.pickPrice}>{usd(m.price)}</span>}
              </li>
            );
          })}
        </ul>
      </fieldset>
      <div className={s.limit}>
        <span><Hint label="The most Nest may invest in a week. Coinbase's spend permission enforces it on Base.">Most per week</Hint></span>
        <Seg label="Weekly limit" value={rule.limit} onChange={rule.setLimit} options={[[100, "$100"], [250, "$250"], [500, "$500"], [1000, "$1,000"]]} />
      </div>
      {!landing && <p className={s.signs}>One signature in your wallet. No gas. It ends on {RULE.until} unless you renew it.</p>}
    </div>
  );
}

function Panel({ title, onClose, children, foot }: { title: React.ReactNode; onClose: () => void; children: React.ReactNode; foot?: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <aside className={s.panel} ref={ref} tabIndex={-1} aria-label={typeof title === "string" ? title : "Details"}>
      <div className={s.panelHead}><h2>{title}</h2><button className={s.iconBtn} onClick={onClose} aria-label="Close"><X size={18} aria-hidden /></button></div>
      <div className={s.panelBody}>{children}</div>
      {foot && <div className={s.panelFoot}>{foot}</div>}
    </aside>
  );
}

const TABS = [["home", "Home", House], ["activity", "Activity", Receipt], ["portfolio", "Portfolio", ChartPieSlice]] as const;

function AppHome() {
  const [open, setOpen] = useState<string | null>(null); // a row id, or "rule"
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("home");
  const rule = useRule(RULE.limit - RULE.used);
  const row = ROWS.find((r) => r.id === open);
  const close = () => setOpen(null);
  return (
    <>
      <main className={s.main} id="home" data-tab={tab} data-panel={open ? "" : undefined}>
        <section className={s.account} aria-label="Your account">
          <div className={s.avail}>
            <p className={s.label}><Hint label="USDC in your wallet on Base. Yours to send or spend at any time.">Available</Hint></p>
            <p className={s.figure}><Logo t="USDC" size={28} />{usd(CASH)}</p>
            <p className={s.sub}>
              Total {usd(TOTAL)} · <a href="#portfolio">{usd(IN_STOCKS)} in stocks</a> · <span className={s.gain}>{signed(GAIN)} ({signedPct((GAIN / COST) * 100)})</span>
            </p>
          </div>
          <div className={s.actions}>
            <button className={`${s.btn} ${s.primary}`}><Plus size={16} weight="bold" aria-hidden />Add money</button>
            <button className={s.btn}><PaperPlaneTilt size={16} aria-hidden />Send</button>
            <button className={s.btn}><LinkSimple size={16} aria-hidden />Pay link</button>
          </div>
        </section>

        <RuleStrip onEdit={() => setOpen("rule")} />

        <div className={s.cols}>
          <section className={s.activity} aria-labelledby="a-act">
            <div className={s.secHead}><h2 id="a-act">Activity</h2><a className={s.link} href="#all">All 31</a></div>
            <ul className={s.rows}>{ROWS.map((r) => <ActivityRow key={r.id} r={r} open={open === r.id} onOpen={() => setOpen(open === r.id ? null : r.id)} />)}</ul>
          </section>
          <section className={s.portfolio} id="portfolio" aria-labelledby="a-port">
            <div className={s.secHead}><h2 id="a-port">Portfolio</h2><span className={s.secNum}>{usd(IN_STOCKS)}</span></div>
            <ul className={s.holds}>
              {HOLDINGS.map((h) => {
                const now = worth(h), g = h.cost ? ((now - h.cost) / h.cost) * 100 : null;
                return (
                  <li key={h.t}>
                    <Logo t={h.t} size={28} />
                    <span className={s.holdName} title={stock(h.t).full}>{stock(h.t).name}<small>{units(h.units)}</small></span>
                    <span className={s.holdNum}>{usd(now)}
                      {g === null ? <small><Hint label="This stock was sent in from another wallet, so Nest has no purchase price for it.">No cost recorded</Hint></small>
                        : <small data-up={g >= 0 || undefined} data-down={g < 0 || undefined}>{signedPct(g)}</small>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </main>

      {row && <Panel title={row.title} onClose={close}><Details r={row} /></Panel>}
      {open === "rule" && (
        <Panel title="Auto-invest" onClose={close} foot={<>
          <button className={s.btn} onClick={() => { rule.reset(); close(); }}>{rule.changed ? "Discard" : "Close"}</button>
          <button className={`${s.btn} ${s.primary}`} disabled={!rule.changed}>Save and sign</button>
        </>}>
          <RuleEditor rule={rule} />
        </Panel>
      )}

      <nav className={s.tabbar} aria-label="Sections">
        <div>{TABS.map(([id, label, Icon]) => <button key={id} aria-pressed={tab === id} onClick={() => { setTab(id); scrollTo({ top: 0 }); }}><Icon size={20} weight={tab === id ? "fill" : "regular"} aria-hidden />{label}</button>)}</div>
      </nav>
    </>
  );
}

function Landing() {
  const rule = useRule();
  return (
    <main className={s.landing}>
      <section className={s.hero}>
        <div className={s.heroCopy}>
          <h1>Your pay lands here and invests itself.</h1>
          <p>Get paid in USDC on Base. Part of every payment buys the stocks you pick, straight into your own wallet.</p>
          <div className={s.heroCta}>
            <Connect theme={d1Theme} className={`${s.btn} ${s.primary} ${s.large}`}>Connect wallet</Connect>
            <span>Base Account or the wallet you already use</span>
          </div>
          <ul className={s.with}>
            <li><Logo t="BASE" size={18} />Runs on Base</li>
            <li><Logo t="COINBASE" size={18} />Stock tokens by Coinbase</li>
            <li><Logo t="AERODROME" size={18} />Swaps on Aerodrome</li>
            <li><Logo t="CHAINLINK" size={18} />Prices from Chainlink</li>
          </ul>
        </div>
        <div className={s.heroCard}>
          <RuleEditor rule={rule} landing />
          <div className={s.heroLines}>
            {rule.plan.legs.map((l) => (
              <div key={l.t}><span><Logo t={l.t} size={20} />{nameOf(l.t)}</span><span className={s.dots} aria-hidden /><b><NumberFlow value={l.usd} locales="en-US" format={{ style: "currency", currency: "USD" }} /></b></div>
            ))}
          </div>
        </div>
      </section>
      <section className={s.how} id="how">
        <h2>How it works</h2>
        <ol>
          <li><b>Sign once</b><span>The split, the stocks and a weekly limit, in one signature.</span></li>
          <li><b>Get paid</b><span>Share a pay link, or send USDC from any wallet or exchange.</span></li>
          <li><b>It invests itself</b><span>The buy lands in your wallet about a minute later.</span></li>
        </ol>
      </section>
    </main>
  );
}

export function D1({ view }: { view: "app" | "landing" }) {
  return (
    <div className={`${d1Theme} ${s.page}`}>
      <Header landing={view === "landing"} />
      {view === "app" ? <AppHome /> : <Landing />}
      <p className={s.foot}>Sample account {short(SAMPLE)} · example figures</p>
    </div>
  );
}
