"use client";

import { Fragment, useMemo, useState } from "react";
import { Mona_Sans, Spline_Sans_Mono } from "next/font/google";
import NumberFlow from "@number-flow/react";
import { CaretDown, ChartLineUp, ListBullets, Minus, PaperPlaneTilt, Plus, SlidersHorizontal } from "@phosphor-icons/react";
import { CASH, COST, GAIN, HOLDINGS, IN_STOCKS, MARKET, ROWS, RULE, SAMPLE, SERIES, TOTAL, bought, mix, pct, shares, short, signed, signedPct, stock, units, usd, worth, type Holding } from "./data";
import { Brand, Connect, Hint, Logo, PayInput, Seg, nameOf, useRule, type RuleState } from "./shared";
import s from "./d2.module.css";

// Direction 2, "Trading desk": the page is the portfolio. A value chart and a positions table on the left, each
// position opening in place; the rule stays open in a rail on the right, so nothing about it hides behind a button.
const sans = Mona_Sans({ subsets: ["latin"], axes: ["wdth"], variable: "--b-sans" });
const mono = Spline_Sans_Mono({ subsets: ["latin"], variable: "--b-mono" });
export const d2Theme = `${sans.variable} ${mono.variable} ${s.theme}`;

const DAY = 86_400_000, TODAY = Date.UTC(2026, 11, 19);
const dayLabel = (back: number) => new Date(TODAY - back * DAY).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const money = { style: "currency", currency: "USD" } as const;

function Header({ landing }: { landing?: boolean }) {
  return (
    <header className={s.header}>
      <div className={s.headerIn}>
        <Brand />
        <nav aria-label="Main" className={s.nav}>
          {landing ? <><a href="#market">Stocks</a><a href="#how">How it works</a><a href="#safety">Safety</a></>
            : <><a href="#portfolio" aria-current="page">Portfolio</a><a href="#activity">Activity</a><a href="#links">Pay links</a></>}
        </nav>
        <div className={s.headerRight}>
          <span className={s.net}><Logo t="BASE" size={16} />Base</span>
          {!landing && <Hint label="A sample account with example figures. Connect a wallet to see your own."><span>Sample account</span></Hint>}
          <Connect theme={d2Theme} className={`${s.btn} ${s.primary} ${s.small}`}>Connect wallet</Connect>
        </div>
      </div>
    </header>
  );
}

/** Total value over time. Moving over the chart reads a day's value into the heading; ticks under it mark payments. */
function Chart() {
  const [range, setRange] = useState<7 | 30 | 90>(30);
  const [at, setAt] = useState<number | null>(null);
  const data = useMemo(() => SERIES.slice(-range), [range]);
  const W = 800, H = 250, L = 4, R = 64, T = 14, B = 26;
  const lo = Math.min(...data), hi = Math.max(...data), span = hi - lo || 1;
  const x = (i: number) => L + (i / (data.length - 1)) * (W - L - R), y = (v: number) => T + (1 - (v - lo) / span) * (H - T - B);
  const line = data.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  const i = at ?? data.length - 1;
  const paid = [0, 3, 10, 17, 21].filter((d) => d < range); // days back with a payment or deposit (19, 16, 9, 2 Dec, 28 Nov)
  const grid = [0.2, 0.5, 0.8].map((f) => lo + span * f);
  return (
    <section className={s.chart} aria-label="Total value over time">
      <div className={s.chartHead}>
        <p><b>{usd(data[i])}</b><span>{at === null ? "Today" : dayLabel(data.length - 1 - i)}</span></p>
        <Seg label="Range" value={range} onChange={(v) => { setRange(v); setAt(null); }} options={[[7, "1W"], [30, "1M"], [90, "3M"]]} />
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Total value, last ${range} days: from ${usd(data[0])} to ${usd(data[data.length - 1])}`}
        onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); const f = ((e.clientX - b.left) / b.width) * W; setAt(Math.max(0, Math.min(data.length - 1, Math.round(((f - L) / (W - L - R)) * (data.length - 1))))); }}
        onPointerLeave={() => setAt(null)}>
        {grid.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={s.gridLine} /><text x={W - R + 8} y={y(v) + 4} className={s.axis}>{usd(v, 0)}</text></g>)}
        <path d={`${line}L${x(data.length - 1)} ${H - B}L${L} ${H - B}Z`} className={s.area} />
        <path d={line} className={s.line} />
        {paid.map((d) => <line key={d} x1={x(data.length - 1 - d)} x2={x(data.length - 1 - d)} y1={H - B + 3} y2={H - B + 9} className={s.paid} />)}
        {[0, Math.floor(data.length / 2), data.length - 1].map((k) => <text key={k} x={x(k)} y={H - 4} textAnchor={k === 0 ? "start" : k === data.length - 1 ? "end" : "middle"} className={s.axis}>{dayLabel(data.length - 1 - k)}</text>)}
        <line x1={x(i)} x2={x(i)} y1={T} y2={H - B} className={s.cross} style={{ opacity: at === null ? 0 : 1 }} />
        <circle cx={x(i)} cy={y(data[i])} r="4.5" className={s.dot} />
      </svg>
      <p className={s.chartNote}><i aria-hidden />A payment or deposit landed</p>
    </section>
  );
}

/** Actual against target: the fill is today's share of the rule's holdings, the tick is the share the rule asks for. */
function MixBar({ actual, target }: { actual: number; target: number }) {
  const off = actual - target;
  return (
    <Hint plain className={s.mix} label={<>{Math.abs(off) < 0.5 ? "On target." : `${off > 0 ? "Over" : "Under"} its target by ${Math.abs(off).toFixed(1)} points.`} New buys go to stocks under target first.</>}>
      <span className={s.mixTrack} aria-hidden><i style={{ width: `${actual * 2}%` }} /><b style={{ left: `${target * 2}%` }} /></span>
      <span className={s.mixNum}>{actual.toFixed(1)}<small> / {target.toFixed(0)}%</small></span>
    </Hint>
  );
}

function Sell({ h }: { h: Holding }) {
  const [part, setPart] = useState<25 | 50 | 75 | 100>(25);
  const m = stock(h.t), out = (worth(h) * part) / 100;
  // A fixed, uneven wobble per stock for the small price line; the price itself is the live one.
  const pts = useMemo(() => {
    let seed = h.t.charCodeAt(0) * 131 + h.t.charCodeAt(1) * 17 + h.t.length, v = 1;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5);
    return Array.from({ length: 48 }, () => (v *= 1 + rand() * 0.022 + m.day / 4800));
  }, [h.t, m.day]);
  const lo = Math.min(...pts), hi = Math.max(...pts);
  return (
    <div className={s.open}>
      <div className={s.openPrice}>
        <p><b>{usd(m.price)}</b><span data-up={m.day >= 0 || undefined} data-down={m.day < 0 || undefined}>{signedPct(m.day)} today</span></p>
        <svg viewBox="0 0 240 56" preserveAspectRatio="none" aria-hidden><path d={pts.map((v, j) => `${j ? "L" : "M"}${(j / 47) * 240} ${52 - ((v - lo) / (hi - lo || 1)) * 48}`).join("")} className={s.line} /></svg>
        <p className={s.openFull}>{m.full} · <Hint label="Coinbase's token for this stock on Base. It carries no shareholder rights, such as voting.">Coinbase stock token</Hint></p>
      </div>
      <div className={s.sell}>
        <p className={s.sellHead}>Sell for USDC</p>
        <Seg label="Share to sell" value={part} onChange={setPart} options={[[25, "25%"], [50, "50%"], [75, "75%"], [100, "Max"]]} />
        <p className={s.sellOut}><span>{units((h.units * part) / 100)} tokens</span><b><NumberFlow value={out} locales="en-US" format={money} /></b></p>
        <button className={`${s.btn} ${s.primary}`}>Review sale</button>
        <p className={s.fine}>Nest pays the network fee. <Hint label="Nest's contract refuses a sale more than 3% under the Chainlink price.">Price guard</Hint> 3%.</p>
      </div>
    </div>
  );
}

function Positions() {
  const [open, setOpen] = useState<string | null>("NVDA");
  const shareOf = Object.fromEntries(mix().map((m) => [m.t, m]));
  return (
    <section className={`${s.block} ${s.positions}`} id="portfolio" aria-labelledby="b-pos">
      <div className={s.blockHead}><h2 id="b-pos">Positions</h2><span className={s.muted}>{usd(IN_STOCKS)} in {HOLDINGS.length} stocks</span></div>
      <div className={s.table}>
        <div className={s.thead} aria-hidden>
          <span>Stock</span><span>Tokens</span><span>Avg cost</span><span>Price</span>
          <span>Value</span><span>Gain</span><span><Hint label="Each stock's share of your rule's holdings today, against the share your rule asks for.">Mix / target</Hint></span><span />
        </div>
        {HOLDINGS.map((h) => {
          const m = stock(h.t), now = worth(h), g = h.cost ? now - h.cost : null, on = open === h.t;
          return (
            <Fragment key={h.t}>
              <button className={s.tr} aria-expanded={on} onClick={() => setOpen(on ? null : h.t)}>
                <span className={s.name}><Logo t={h.t} size={26} /><span title={m.full}>{m.name}</span></span>
                <span className={s.num}>{units(h.units)}</span>
                <span className={s.num}>{h.cost ? usd(h.cost / h.units) : <Hint label="This stock was sent in from another wallet, so there is no purchase price for it.">None</Hint>}</span>
                <span className={s.num}>{usd(m.price)}</span>
                <span className={`${s.num} ${s.strong}`}>{usd(now)}</span>
                <span className={s.num} data-up={(g ?? 0) > 0 || undefined} data-down={(g ?? 0) < 0 || undefined}>{g === null ? "" : <>{signed(g)}<small>{signedPct((g / h.cost!) * 100)}</small></>}</span>
                <span>{shareOf[h.t] ? <MixBar actual={shareOf[h.t].actual} target={shareOf[h.t].target} /> : <span className={s.muted}>Not in your rule</span>}</span>
                <CaretDown className={s.caret} size={14} aria-hidden />
              </button>
              {on && <Sell h={h} />}
            </Fragment>
          );
        })}
      </div>
    </section>
  );
}

function ActivityTable() {
  return (
    <section className={`${s.block} ${s.activityBlock}`} id="activity" aria-labelledby="b-act">
      <div className={s.blockHead}><h2 id="b-act">Activity</h2><a href="#all">All 31</a></div>
      <ul className={s.act}>
        {ROWS.slice(0, 7).map((r) => (
          <li key={r.id}>
            <span className={s.actDate}>{r.date}</span>
            <span className={s.actTitle}>{r.kind === "agent" && <Logo t="BANKR" size={18} />}{r.title}</span>
            <span className={s.actBuys}>
              {r.sold && r.kind === "rebalance" && <><Logo t={r.sold.t} size={18} /><span className={s.muted}>to</span></>}
              {r.kind === "sale" && r.sold && <Logo t={r.sold.t} size={18} />}
              {r.buys.map((l) => <Hint plain key={l.t} label={<>{nameOf(l.t)}: {usd(l.usd)}</>}><Logo t={l.t} size={18} /></Hint>)}
              {bought(r) > 0 && <span className={s.num}>{usd(bought(r))}</span>}
            </span>
            <span className={s.actState} data-state={r.state}>{r.state}</span>
            <span className={`${s.num} ${s.actAmt}`}>{r.kind === "agent" || r.kind === "rebalance" ? "" : signed(r.cash)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The rule, always open. Change anything and the preview answers at once; saving asks the wallet for one signature. */
function Rail({ rule, landing }: { rule: RuleState; landing?: boolean }) {
  const parts = shares(rule.weights), { plan } = rule;
  return (
    <aside className={s.rail} aria-labelledby="b-rule">
      <div className={s.blockHead}><h2 id="b-rule">Auto-invest</h2>{!landing && <span className={s.onWord}>On</span>}</div>
      <div className={s.split}>
        <div><span>Keep</span><b>{rule.keep}%</b></div>
        <input type="range" min={20} max={95} step={5} value={rule.keep} onChange={(e) => rule.setKeep(Number(e.target.value))} aria-label="Share of each payment kept as USDC" style={{ "--v": `${((rule.keep - 20) / 75) * 100}%` } as React.CSSProperties} />
        <div><span>Invest</span><b className={s.inv}>{100 - rule.keep}%</b></div>
      </div>
      <ul className={s.picks}>
        {parts.map((p) => (
          <li key={p.t}>
            <Logo t={p.t} size={22} /><span className={s.pickName} title={stock(p.t).full}>{nameOf(p.t)}</span>
            <span className={s.num}>{pct(p.share, 0)}</span>
            <span className={s.stepper} role="group" aria-label={`${nameOf(p.t)} weight`}>
              <button type="button" onClick={() => rule.weigh(p.t, -1)} disabled={rule.weights[p.t] <= 1} aria-label="Less"><Minus size={11} weight="bold" aria-hidden /></button>
              <button type="button" onClick={() => rule.weigh(p.t, 1)} disabled={rule.weights[p.t] >= 10} aria-label="More"><Plus size={11} weight="bold" aria-hidden /></button>
            </span>
          </li>
        ))}
      </ul>
      <div className={s.add} role="group" aria-label="Stocks in your rule">
        {MARKET.map((m) => (
          <Hint plain key={m.t} label={<>{m.full}{rule.weights[m.t] ? ": in your rule" : ""}</>}>
            <button type="button" aria-pressed={!!rule.weights[m.t]} aria-label={m.name} onClick={() => rule.toggle(m.t)}><Logo t={m.t} size={22} /></button>
          </Hint>
        ))}
      </div>
      <div className={s.rowLine}>
        <Hint label="The most Nest may invest in a week. Coinbase's spend permission enforces it on Base.">Most per week</Hint>
        <Seg label="Weekly limit" value={rule.limit} onChange={rule.setLimit} options={[[250, "$250"], [500, "$500"], [1000, "$1,000"]]} />
      </div>
      <div className={s.preview}>
        <p>A payment of <PayInput value={rule.pay} onChange={rule.setPay} label="Payment to try, in dollars" /></p>
        <div className={s.bar} aria-hidden><i style={{ flexGrow: plan.kept }} />{plan.legs.map((l) => <b key={l.t} style={{ flexGrow: l.usd }} />)}</div>
        <dl>
          <div><dt>Kept as USDC</dt><dd><NumberFlow value={plan.kept} locales="en-US" format={money} /></dd></div>
          {plan.legs.map((l) => <div key={l.t}><dt><Logo t={l.t} size={16} />{nameOf(l.t)}</dt><dd><NumberFlow value={l.usd} locales="en-US" format={money} /></dd></div>)}
        </dl>
        {plan.capped && <p className={s.fine}>The weekly limit has {usd(rule.room, 0)} left; the rest stays as USDC.</p>}
      </div>
      {landing ? <Connect theme={d2Theme} className={`${s.btn} ${s.primary}`}>Connect wallet to turn it on</Connect> : (
        <div className={s.railFoot}>
          <button className={s.btn} disabled={!rule.changed} onClick={rule.reset}>Reset</button>
          <button className={`${s.btn} ${s.primary}`} disabled={!rule.changed}>Save and sign</button>
        </div>
      )}
      {!landing && <>
        <p className={s.fine}>One signature, no gas. Ends {RULE.until} unless renewed.</p>
        <ul className={s.autos} aria-label="Connected">
          <li><Logo t="BANKR" size={20} /><span>Bankr agent</span><b>Can invest</b></li>
          <li><Logo t="TELEGRAM" size={20} /><span>Telegram alerts</span><b>On</b></li>
        </ul>
      </>}
    </aside>
  );
}

const TABS = [["portfolio", "Portfolio", ChartLineUp], ["rule", "Rule", SlidersHorizontal], ["activity", "Activity", ListBullets]] as const;

function AppHome() {
  const rule = useRule(RULE.limit - RULE.used);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("portfolio");
  return (
    <>
      <main className={s.main} data-tab={tab}>
        <section className={s.top} aria-label="Your account">
          <div>
            <p className={s.label}>Total</p>
            <p className={s.figure}>{usd(TOTAL)}</p>
            <p className={s.sub}><span data-up>{signed(GAIN)} ({signedPct((GAIN / COST) * 100)})</span> on what you paid</p>
          </div>
          <dl className={s.readouts}>
            <div><dt><Hint label="USDC in your wallet on Base. Yours to send or spend at any time.">Cash</Hint></dt><dd><Logo t="USDC" size={16} />{usd(CASH)}</dd></div>
            <div><dt>Stocks</dt><dd>{usd(IN_STOCKS)}</dd></div>
            <div><dt><Hint label="Invested this week against your weekly limit.">This week</Hint></dt><dd>{usd(RULE.used, 0)}<small> of {usd(RULE.limit, 0)}</small></dd></div>
          </dl>
          <div className={s.actions}>
            <button className={`${s.btn} ${s.primary}`}><Plus size={16} weight="bold" aria-hidden />Add money</button>
            <button className={s.btn}><PaperPlaneTilt size={16} aria-hidden />Send</button>
          </div>
        </section>
        <div className={s.grid}>
          <div className={s.left}><Chart /><Positions /><ActivityTable /></div>
          <Rail rule={rule} />
        </div>
      </main>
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
        <h1>Your pay lands here and invests itself.</h1>
        <p>Get paid in USDC on Base. Part of every payment buys the stocks you pick, straight into your own wallet.</p>
      </section>
      <div className={s.bench}>
        <section className={s.block} id="market" aria-labelledby="b-mkt">
          <div className={s.blockHead}><h2 id="b-mkt">Pick your stocks</h2><span className={s.muted}>{MARKET.length} Coinbase stock tokens on Base</span></div>
          <div className={s.market}>
            <div className={s.thead} aria-hidden><span>Stock</span><span>Price</span><span>Today</span><span><Hint label="USDC and stock sitting in this stock's pool on Aerodrome. Deeper pools move less when you buy.">Pool depth</Hint></span><span /></div>
            {MARKET.map((m) => (
              <button key={m.t} className={s.tr} aria-pressed={!!rule.weights[m.t]} onClick={() => rule.toggle(m.t)}>
                <span className={s.name}><Logo t={m.t} size={26} /><span>{m.name}<small>{m.full}</small></span></span>
                <span className={s.num}>{usd(m.price)}</span>
                <span className={s.num} data-up={m.day >= 0 || undefined} data-down={m.day < 0 || undefined}>{signedPct(m.day)}</span>
                <span className={s.num}>${(m.depth / 1e6).toFixed(2)}M</span>
                <span className={s.pickState}>{rule.weights[m.t] ? "In your rule" : "Add"}</span>
              </button>
            ))}
          </div>
        </section>
        <Rail rule={rule} landing />
      </div>
      <ul className={s.with}>
        <li><Logo t="BASE" size={18} />Runs on Base</li>
        <li><Logo t="COINBASE" size={18} />Stock tokens by Coinbase</li>
        <li><Logo t="AERODROME" size={18} />Swaps on Aerodrome</li>
        <li><Logo t="CHAINLINK" size={18} />Prices from Chainlink</li>
        <li><Logo t="BANKR" size={18} />Works with Bankr</li>
      </ul>
    </main>
  );
}

export function D2({ view }: { view: "app" | "landing" }) {
  return (
    <div className={`${d2Theme} ${s.page}`}>
      <Header landing={view === "landing"} />
      {view === "app" ? <AppHome /> : <Landing />}
      <p className={s.foot}>Sample account {short(SAMPLE)} · example figures</p>
    </div>
  );
}
