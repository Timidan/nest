"use client";

// Nest's landing told as one payment (#0-story). The visitor's sample payment fills the first row and its steps, which the
// scroll walks through on the row's own cards; then the rule it runs under, one real payment on Base, the indexes and the close.
import { useContext, useEffect, useState, useSyncExternalStore } from "react";
import { motion } from "motion/react";
import { ArrowSquareOut, Play, Prohibit, Scales, ShieldCheck, Wallet } from "@phosphor-icons/react";
import { BASESCAN, ROUTER } from "@/lib/chain";
import { INDEXES } from "@/lib/indexes";
import { LIMITS } from "@/lib/rules";
import { MARKET, short, usd, type Leg } from "./data";
import { Backdrop, Landing, ModelCtx, Page, SAMPLE_MODEL, Theme, useFlip, useModel, type LiveModel } from "./d4";
import { Goo } from "./goo";
import { MARK } from "./marks";
import { pill } from "./parts";
import { PhoneTop } from "./phone-story";
import ph from "./phone-story.module.css";
import { Connect, Hint, Logo, nameOf, useRule, type RuleState } from "./shared";
import d from "./d4.module.css";
import s from "./story.module.css";

export const START = { keep: 80, weights: { NVDA: 5, MSFT: 5 } as Record<string, number>, limit: 100, pay: 400 };
export const TAG = "Sample payment · no money moves";
const cents = (n: number) => Math.round(n * 100) / 100;
export const fig = (n: number) => { const c = cents(n); return usd(c, Number.isInteger(c) ? 0 : 2); };
const weight = (n: number) => `${+n.toFixed(1)}%`;
/** What this payment keeps and invests, from the buys themselves (each rounded to the cent), as the cards show it. */
export const sums = (r: RuleState) => { const invest = cents(r.plan.legs.reduce((a, l) => a + l.usd, 0)); return { invest, kept: cents(r.pay - invest) }; };
/** The rule's buys in the order the try card lists its stocks. */
export const ordered = (legs: Leg[]) => [...legs].sort((a, b) => MARKET.findIndex((m) => m.t === a.t) - MARKET.findIndex((m) => m.t === b.t));
export const named = (ts: string[]) => (ts.length <= 2 ? ts.map(nameOf).join(" and ") : `${ts.length} stocks`);
export const held = (r: RuleState) => cents(r.plan.want) - sums(r).invest; // what the weekly limit holds back from this payment

/** An outside link, said to open in a new tab. */
export function Out({ href, children }: { href: string; children: React.ReactNode }) {
  return <a className={s.out} href={href} target="_blank" rel="noopener noreferrer">{children}<ArrowSquareOut size={14} aria-hidden /><span className={s.hidden}>(opens in a new tab)</span></a>;
}

/** The mark, faint, in the ground's own tones. */
function Mark({ className }: { className: string }) {
  return <svg className={className} viewBox={MARK.crop ?? "8 8 84 84"} preserveAspectRatio="xMidYMid slice" aria-hidden><path d={MARK.kept} /><path d={MARK.invested} /></svg>;
}

/** Under the try card's own controls: the weekly limit, a line that confirms a change, and the play on request. */
function TryMore({ rule, play }: { rule: RuleState; play: () => void }) {
  const key = `${rule.pay}|${rule.keep}|${rule.limit}|${JSON.stringify(rule.weights)}`;
  const [start] = useState(key), [changed, setChanged] = useState(false);
  if (!changed && key !== start) setChanged(true);
  return <>
    <div className={s.limit}>
      <span id="st-limit">Most per week</span>
      <div className={s.track} role="group" aria-labelledby="st-limit">
        {LIMITS.map((n) => <button key={n} type="button" aria-pressed={rule.limit === n} onClick={() => rule.setLimit(n)}>{usd(n, 0)}</button>)}
      </div>
    </div>
    <output className={s.said}>{changed && `Keep ${rule.keep}% · ${fig(sums(rule).kept)} stays as USDC · ${fig(sums(rule).invest)} would buy stocks`}</output>
    <button type="button" className={s.preview} onClick={play}><Play size={14} weight="fill" aria-hidden />Preview split</button>
  </>;
}

/** Under the payment's split: the weekly limit when it binds, then when the stocks arrive and who pays the fee. */
function PayRows({ rule }: { rule: RuleState }) {
  return (
    <dl className={`${d.checks} ${s.payRows}`}>
      {rule.plan.capped && <div className={s.bound}><dt>Weekly limit</dt><dd>{fig(held(rule))} kept back</dd></div>}
      <div><dt>Arrives in your wallet</dt><dd>A few minutes after it lands</dd></div>
      <div><dt>Network fee</dt><dd>Paid by Nest</dd></div>
    </dl>
  );
}

const WALK = "The same payment, step by step";
/** The four steps in words, with the visitor's own figures. */
function walkOf(rule: RuleState) {
  const { plan } = rule, legs = ordered(plan.legs), sum = sums(rule);
  return [
    ["Sign your rule", "Choose a split, your stocks and a weekly limit, then sign once.", `Holds to it: keep ${rule.keep}%, invest ${100 - rule.keep}% in ${named(legs.map((l) => l.t))}, at most ${usd(rule.limit, 0)} a week.`],
    ["A client pays your link", "Share your pay link.", `Sees +${fig(rule.pay)} USDC from Your client land in your wallet.`],
    ["It splits", "Nothing to do.", `Keeps ${fig(sum.kept)} as USDC and sets ${fig(sum.invest)} to invest${plan.capped ? `, as the weekly limit holds back ${fig(held(rule))}` : ""}.`],
    ["Stocks in your wallet", "Hold, send or sell them any time.", legs.length <= 2 ? `Would buy ${legs.map((l) => `${fig(l.usd)} of ${nameOf(l.t)}`).join(" and ")}, straight into your wallet.` : `Would buy ${legs.length} stocks for ${fig(sum.invest)}, straight into your wallet.`],
  ];
}

/** What you sign, and the four things the contract refuses: the real safety section's own words and link. */
export function Signed({ rule, phone }: { rule: RuleState; phone?: { on: boolean; set: (on: boolean) => void } }) {
  const legs = ordered(rule.plan.legs);
  const refusals = [
    [Wallet, "Send your stock anywhere else", "Only to the wallet that signed"],
    [Prohibit, "Buy a stock you did not pick", "Your picks are signed"],
    [Scales, "Overpay", <>At most 3.1% over <Hint className={s.partner} label="Each buy is checked against a Chainlink price and refused if the pool's price is too far from it."><Logo t="CHAINLINK" size={15} />Chainlink</Hint>, 8.7% on a <Hint label="When markets are closed, the check uses the last closing price with a wider allowance.">stale price</Hint></>],
    [ShieldCheck, "Go over your weekly limit", <>Enforced by <span className={s.partner}><Logo t="COINBASE" size={15} />Coinbase</span></>],
  ] as const;
  return (
    <section className={`${s.part} ${s.sided}`} id="safety" aria-labelledby="st-safety">
      <div className={s.head}>
        <h2 className={s.h2} id="st-safety">What you sign, and how you turn it off</h2>
        {ROUTER && <Out href={`${BASESCAN}/address/${ROUTER}#code`}>Read the contract {short(ROUTER)}</Out>}
      </div>
      <div className={`${d.card} ${s.signed}`}>
        {phone ? <>
          {/* a phone: the rule as a switch to try. Off keeps the whole sample payment; nothing here reaches a wallet */}
          <div className={ph.tryHead}><h3 className={s.cardTitle}>Try auto-invest</h3><span>{phone.on ? "On" : "Off"}<button type="button" role="switch" aria-checked={phone.on} aria-label="Try auto-invest" className={ph.switch} onClick={() => phone.set(!phone.on)}><i /></button></span></div>
          <div className={`${d.track} ${ph.bar} ${ph.tryBar}`} aria-hidden><div className={ph.fill}><i className={d.kept} style={{ flexGrow: rule.keep }} /><i className={`${d.leg} ${ph.leg}`} style={{ flexGrow: 100 - rule.keep }}><i className={ph.whole} style={{ opacity: phone.on ? 0 : 1, transition: "opacity 200ms ease-out" }} /></i></div></div>
          <p className={s.said}>{phone.on && sums(rule).invest > 0 ? `Of ${fig(rule.pay)}: ${fig(sums(rule).kept)} stays as USDC, ${fig(sums(rule).invest)} would buy stocks` : `Off: all ${fig(rule.pay)} stays as USDC`}{phone.on && rule.plan.capped && <small className={ph.capped}>Weekly limit: {fig(held(rule))} kept back</small>}</p>
        </> : <div className={d.cardHead}><h3 className={s.cardTitle}>Your rule</h3><span className={s.quiet}>Sample</span></div>}
        <dl className={s.terms}>
          <div><dt>Keep</dt><dd>{rule.keep}% as USDC</dd></div>
          <div><dt>Invest</dt><dd className={d.inv}>{100 - rule.keep}%</dd></div>
          <div><dt>Stocks</dt><dd>{legs.map((l) => <span key={l.t}><Logo t={l.t} size={20} />{nameOf(l.t)}</span>)}</dd></div>
          {phone ? <div><dt id="ph-limit">Most per week</dt><dd><div className={s.track} role="group" aria-labelledby="ph-limit">{LIMITS.map((n) => <button key={n} type="button" aria-pressed={rule.limit === n} onClick={() => rule.setLimit(n)}>{usd(n, 0)}</button>)}</div></dd></div>
            : <div><dt>Weekly limit</dt><dd>At most {usd(rule.limit, 0)}</dd></div>}
        </dl>
        <p className={s.sign}>One signature in your wallet. Turn it off any time, free.</p>
      </div>
      <div className={`${d.card} ${s.refuse}`}>
        <div className={d.cardHead}><h3 className={s.cardTitle}>What Nest cannot do</h3></div>
        <ul>
          {refusals.map(([Icon, title, why]) => (
            <li key={title}><span className={s.well}><Icon size={20} aria-hidden /></span><span><b>{title}</b><small>{why}</small></span><span className={s.refused}>Refused</span></li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export const TEAM = "0xea42d3b1364c86daf72d42e9e049dd5c44974a2c";
export const PAID = "0xeef184d10a0caa951f3820adc5a8d84c25daee3303bb9caef6a1853b8f7ac3a2";
export const BOUGHT = "0xc01cbe02dbfddc98dcf5d48d531edf83f6a71f71779199c0e23ff8a49a340ddf";
/** The team's real test on 8 December, as a receipt: every figure from the README, every transaction linked. */
export function Receipt() {
  return (
    <section className={`${s.part} ${s.sided}`} aria-labelledby="st-real">
      <div className={s.head}>
        <h2 className={s.h2} id="st-real">One payment Nest processed on Base</h2>
        <p className={s.sub}>8 December 2026, the team&rsquo;s wallet <Out href={`${BASESCAN}/address/${TEAM}`}>{short(TEAM)}</Out></p>
      </div>
      <div className={`${d.card} ${s.receipt}`}>
        <p className={s.real}><Logo t="BASE" size={18} />Real transactions on Base mainnet. The payment above was a sample.</p>
        <ol className={s.lines}>
          <li><time>05:25:18 UTC</time><span><b>Rule signed</b><small>Keep 75%, invest 25% in <span className={s.partner}><Logo t="NVDA" size={16} />NVIDIA</span> and <span className={s.partner}><Logo t="ANT" size={16} />Anthropic</span> at 50/50, at most $20 a week.</small></span></li>
          <li><time>07:52:12 UTC</time><span><b>$0.50 USDC paid into the wallet</b><small><Out href={`${BASESCAN}/tx/${PAID}`}>{short(PAID)}</Out></small></span></li>
          <li><time>07:54:20 UTC</time><span><b>25% invested</b><small>$0.125 buys 0.00053401 ANTc and 0.00046624 NVDAc. <Out href={`${BASESCAN}/tx/${BOUGHT}`}>{short(BOUGHT)}</Out></small></span></li>
        </ol>
        <p className={s.took}>Bought 2 min 8 s after the payment landed.</p>
      </div>
    </section>
  );
}

/** Follow fills the try card with an index and goes back to it. On the real page a wallet this browser knows goes straight
 * to the app's rule sheet with the index, and otherwise the index rides in the address so signing in carries it. The link
 * itself stays for opening in a new tab. */
export function useFollow(rule: RuleState, phone?: boolean) {
  const real = !!useModel().cta;
  return (e: React.MouseEvent, members: string[]) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    const query = `?basket=${members.map((m) => `${m}:5`).join(",")}`;
    if (real && localStorage.getItem("nest.account")) return location.assign(`/app${query}`);
    if (real) history.replaceState(null, "", `/${query}#rule`);
    rule.pick(Object.fromEntries(members.filter((t) => MARKET.some((m) => m.t === t)).map((t) => [t, 5])));
    const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    if (phone) return scrollTo({ top: 0, behavior }); // a phone's try card is the first screen (and stays put under the story, so its own place is no guide)
    document.getElementById("rule")?.scrollIntoView({ block: "center", behavior });
  };
}
/** The indexes as allocation cards. */
export function Indexes({ rule, phone }: { rule: RuleState; phone?: boolean }) {
  const follow = useFollow(rule, phone);
  return (
    <section className={s.part} id="stocks" aria-labelledby="st-indexes">
      <h2 className={s.h2} id="st-indexes">Indexes</h2>
      <ul className={phone ? `${s.indexes} ${ph.swipe}` : s.indexes}>
        {INDEXES.map((i) => (
          <li key={i.id} className={`${d.card} ${s.index}`}>
            <h3>{i.name}</h3>
            <ul className={s.list}>{i.members.map((m) => <li key={m}><Logo t={m} size={24} /><span>{nameOf(m)}</span><small>{weight(100 / i.members.length)}</small></li>)}</ul>
            <a className={`${pill.quiet} ${s.follow}`} href={`/?basket=${i.members.map((m) => `${m}:5`).join(",")}#rule`} onClick={(e) => follow(e, i.members)}>Follow</a>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Close() {
  const theme = useContext(Theme), { cta } = useModel(); // the real page's own sign-in, or the design page's sample one
  return (
    <section className={s.close} aria-labelledby="st-close">
      <Mark className={s.closeMark} />
      <h2 id="st-close">That was a sample payment. Sign your own rule.</h2>
      {cta ? <motion.button type="button" whileTap={{ scale: 0.97 }} className={`${d.pill} ${d.cta}`} onClick={cta.onClick} disabled={cta.busy}><Goo />{cta.label}</motion.button>
        : <Connect theme={theme} className={`${d.pill} ${d.cta}`}><Goo />Connect wallet</Connect>}
    </section>
  );
}

/** The real page: an index followed further down fills the card, and a mix tried here is the first rule's draft. */
export function useDraft(rule: RuleState, live: boolean) {
  useEffect(() => {
    if (!live) return;
    const take = () => {
      const raw = new URLSearchParams(location.search).get("basket") ?? "";
      rule.pick(Object.fromEntries(raw.split(",").map((p) => p.split(":")[0]?.toUpperCase()).filter((t) => MARKET.some((m) => m.t === t)).map((t) => [t, 5])));
    };
    take();
    addEventListener("nest:basket", take);
    return () => removeEventListener("nest:basket", take);
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (live && rule.changed) sessionStorage.setItem("nest.try", JSON.stringify({ keep: rule.keep, limit: rule.limit, basket: Object.entries(rule.weights).map(([t, n]) => `${t}:${n}`).join() }));
  }, [live, rule.changed, rule.keep, rule.limit, rule.weights]);
}

/** The landing told as one payment. On the design page it is a sample with its own theme switch; the real landing gives it
 * its sign-in (`cta`), the header's right side and links, its footer, and the page's light or dark. */
const NARROW = "(max-width: 720px)";
const watch = (f: () => void) => { const m = matchMedia(NARROW); m.addEventListener("change", f); return () => m.removeEventListener("change", f); };
/** `phone`: at 720px and under, the phone's own story takes the first row's place.
 * The rule, the ids and what the address or a followed index asks for live here, once, whichever tree is shown. */
export function Story({ depth = 1, dark: shown, onFlip, cta, header, foot, phone }: {
  depth?: 0 | 1 | 2; dark?: boolean; onFlip?: (e: React.MouseEvent) => void; cta?: LiveModel["cta"]; header?: LiveModel["header"]; foot?: React.ReactNode; phone?: boolean;
}) {
  const own = useFlip();
  const [dark, flip] = shown !== undefined && onFlip ? [shown, onFlip] : [own.dark, own.flip];
  const rule = useRule(START.limit, START);
  // null until this browser has been asked (the server's page, and the first pass over it): then both trees are in the
  // page and CSS shows the right one, so a phone never paints the desktop row; after that only one is mounted.
  const narrow = useSyncExternalStore(watch, () => matchMedia(NARROW).matches, () => null);
  const small = !!phone && narrow === true;
  const [auto, setAuto] = useState(true); // the phone's "Try auto-invest" switch
  useDraft(rule, !!cta);
  const model: LiveModel = cta ? { ...SAMPLE_MODEL, cta, header, foot, on: { addMoney: cta.onClick, send: cta.onClick, payLink: cta.onClick } } : SAMPLE_MODEL; // the stage is an example: its buttons lead in
  return (
    <ModelCtx.Provider value={model}>
    <Page dark={dark} flip={flip} depth={depth} ground="plain" landing foot={false} live={!!cta}>
      <span className={s.top}><Backdrop /></span>
      {!phone ? <Landing rule={rule} settle linked more={(play) => <TryMore rule={rule} play={play} />} rows={<PayRows rule={rule} />} walk={{ title: WALK, steps: walkOf(rule) }} /> : <>
        {narrow !== true && <div className={ph.desk}><Landing rule={rule} settle linked more={(play) => <TryMore rule={rule} play={play} />} rows={<PayRows rule={rule} />} walk={{ title: WALK, steps: walkOf(rule) }} /></div>}
        {narrow !== false && <div className={ph.only}><PhoneTop rule={rule} on={auto} picked={small} /></div>}
      </>}
      <div className={s.below}>
        <div className={s.seam}><svg className={s.seamMark} viewBox="8 8 84 84" aria-hidden><path d={MARK.kept} /><path d={MARK.invested} /></svg></div>
        <Signed rule={rule} phone={small ? { on: auto, set: setAuto } : undefined} />
        <Receipt />
        <Indexes rule={rule} phone={small} />
        <Close />
      </div>
    </Page>
    </ModelCtx.Provider>
  );
}
