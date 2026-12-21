"use client";

import { useContext, useEffect, useState } from "react";
import { ArrowSquareOut, Check, DownloadSimple, LinkSimple } from "@phosphor-icons/react";
import { createPublicClient, http, toHex, type Hex } from "viem";
import { base } from "viem/chains";
import { copy, toast } from "./ui";
import { Logo } from "./design/directions/shared";
import { LiveNotice, LiveSheet, pill } from "./design/directions/parts";
import { Theme } from "./design/directions/d4";
import d from "./design/directions/d4.module.css";
import a from "./app-parts.module.css";
import { BASESCAN, POOL } from "@/lib/chain";
import { boxAddress, boxHashOf, newSalt, nullifierOf, poolAbi, seal } from "@/lib/privatepay";

const BOX_KEY = process.env.NEXT_PUBLIC_BOX_KEY; // the payout worker's public key (RSA-OAEP, SPKI, base64)
const BOX_CODE_HASH = process.env.NEXT_PUBLIC_BOX_CODE_HASH as Hex | undefined;
export const privateLinksOn = !!(POOL && BOX_KEY && BOX_CODE_HASH);

type Link = { label: string; box: Hex; boxHash: string; salt: string; prompt: boolean; created: number; saved?: boolean };
const store = (account: string) => `nest.private-links.${account.toLowerCase()}`;
const read = (account: string): Link[] => { try { return JSON.parse(localStorage.getItem(store(account)) ?? "[]"); } catch { return []; } };

/** What the user keeps: with it, the pool's public record and the published circuit, the money reaches them without Nest. */
function recoveryFile(account: string, l: Link) {
  const body = JSON.stringify({ what: "Nest private pay link", client: l.label, chain: 8453, pool: POOL, wallet: account, salt: l.salt, boxHash: l.boxHash, box: l.box, created: new Date(l.created).toISOString() }, null, 2);
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([body], { type: "application/json" })), download: `nest-private-link-${l.label.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "client"}.json` });
  a.click();
  URL.revokeObjectURL(a.href);
}

/** A USDC amount: the logo, then the number. No "$": it is USDC, not a dollar price. `value` is in whole USDC. */
function Usdc({ value, size = 16 }: { value: number; size?: number }) {
  return <span className={a.amount}><Logo t="USDC" size={size} />{value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}<span className={a.hidden}> USDC</span></span>;
}

type Note = { i: number; a: number };
type Status = Record<string, { ready: boolean; received: number; waiting: number; notes: Note[] }>;

/** The private half of Add money. `live` is the payout worker's heartbeat: without it no new link is made. */
export function PrivateLinks({ account, live }: { account: Hex; live: boolean }) {
  const [links, setLinks] = useState<Link[]>([]);
  const [status, setStatus] = useState<Status>({});
  const [label, setLabel] = useState("");
  const [prompt, setPrompt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<Link | null>(null); // made, and waiting for its recovery file to be saved
  const [detail, setDetail] = useState<Link | null>(null); // the link whose payments are open
  const [saved, setSaved] = useState(false);
  useEffect(() => setLinks(read(account)), [account]);
  // Each link's state, asked by box address only; a new link turns Ready once the payout worker has opened it.
  useEffect(() => {
    if (!links.length) return;
    const pull = () => fetch("/api/boxes/status", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ boxes: links.slice(0, 50).map((l) => l.box) }) })
      .then((r) => (r.ok ? r.json() : Promise.reject())).then((rows: { box: string; ready: boolean; received: number; waiting: number; notes: Note[] }[]) => setStatus((old) => ({ ...old, ...Object.fromEntries(rows.map((r) => {
        const box = links.find((l) => l.box.toLowerCase() === r.box)?.box ?? r.box;
        // A sweep empties the box a few minutes before its notes are counted (safe block), so never show less than before.
        return [box, { ready: r.ready, received: Math.max(r.received, old[box]?.received ?? 0), waiting: r.waiting, notes: r.notes ?? old[box]?.notes ?? [] }];
      })) }))).catch(() => {}); // unanswered: what was known stays, and the next pull tries again
    pull();
    const t = setInterval(pull, 15_000);
    return () => clearInterval(t);
  }, [links]);
  const ready = (l: Link) => !!status[l.box]?.ready;
  // A link is only copied once its recovery file is known to be saved: the user picks the file they saved and it must
  // open this very link (its wallet and salt make this box). A download that was cancelled therefore unlocks nothing.
  const [checking, setChecking] = useState(false);
  const confirm = async (l: Link, f: File | undefined) => {
    if (!f) return;
    try {
      const r = JSON.parse(await f.text()) as { wallet?: string; salt?: string; boxHash?: string };
      if (String(r.wallet).toLowerCase() !== account.toLowerCase() || BigInt(r.boxHash ?? -1) !== BigInt(l.boxHash) || boxHashOf(account, BigInt(r.salt ?? -1)) !== BigInt(l.boxHash)) throw new Error();
      const all = read(account).map((x) => (x.box === l.box ? { ...x, saved: true } : x));
      localStorage.setItem(store(account), JSON.stringify(all));
      setLinks(all);
      setSaved(true);
    } catch {
      toast(`Not the file for ${l.label}. Pick the one you just saved.`);
    }
  };
  const url = (l: Link) => `${location.origin}/pay/${l.box}`;

  const make = async () => {
    if (!label.trim() || busy) return;
    setBusy(true);
    try {
      const salt = newSalt(), boxHash = boxHashOf(account, salt), box = boxAddress(POOL!, boxHash, BOX_CODE_HASH!);
      const res = await fetch("/api/boxes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ box, boxHash: toHex(boxHash), payload: await seal(BOX_KEY!, account, salt, prompt) }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Unable to make the link. Try again.");
      const l: Link = { label: label.trim(), box, boxHash: toHex(boxHash), salt: salt.toString(), prompt, created: Date.now() };
      const all = [l, ...read(account)];
      localStorage.setItem(store(account), JSON.stringify(all));
      setLinks(all);
      setLabel("");
      setSaved(false);
      setChecking(false);
      setFresh(l);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const step = !checking ? 0 : !saved ? 1 : 2; // where the user is in saving the recovery file
  const theme = useContext(Theme); // the sheets here open over the Pay link sheet: edged as the layer on top
  const save = () => { recoveryFile(account, fresh!); setChecking(true); };
  return (
    <div className={a.private}>
      {!live && <LiveNotice tone="warning" title="Private payouts are paused. Payments wait at each link." />}
      <form className={a.form} onSubmit={(e) => { e.preventDefault(); make(); }}>
        <label className={a.field}>
          <span>Client</span>
          <input value={label} onChange={(e) => setLabel(e.target.value.slice(0, 40))} placeholder="Their name or company" autoComplete="off" />
        </label>
        <label className={a.choice}>
          <input type="checkbox" checked={prompt} onChange={(e) => setPrompt(e.target.checked)} />
          <span className={a.choiceCard}>Pay out the same day<small>Easier for a client to match payouts to you. By default, up to 7 days.</small></span>
          <span className={a.choiceCheck} aria-hidden><Check size={14} weight="bold" /></span>
        </label>
        <button type="submit" className={`${pill.main} ${a.main} ${a.wide}`} disabled={!live || !label.trim() || busy}>
          {busy ? "Making the link…" : <><LinkSimple size={18} weight="bold" aria-hidden />Make a link</>}
        </button>
      </form>
      {links.length > 0 && (
        <section className={a.links} aria-labelledby="private-links">
          <h3 id="private-links">Your links</h3>
          <ul>
            {links.map((l) => (
              <li key={l.box}>
                <button type="button" className={a.linkBtn} onClick={() => setDetail(l)} aria-label={`${l.label}: payments and payouts`}>
                  <b>{l.label}</b>
                  <span>{!status[l.box] ? <span className={a.dash} /> /* not known yet: not "Setting up" */ : status[l.box].received ? <><Usdc value={status[l.box].received / 1e6} size={14} /> received{status[l.box].waiting >= 10_000 && <>, <Usdc value={status[l.box].waiting / 1e6} size={14} /> waiting</>}</>
                    : ready(l) ? <span className={a.state} data-on>Ready</span> : <span className={a.state} data-wait>Setting up</span>}</span>
                </button>
                <button type="button" className={`${pill.quiet} ${a.quiet} ${a.iconBtn}`} onClick={() => recoveryFile(account, l)} aria-label={`Recovery file for ${l.label}`} title="Recovery file"><DownloadSimple size={18} aria-hidden /></button>
                <button type="button" className={`${pill.quiet} ${a.quiet} ${a.small}`} disabled={!ready(l)} onClick={() => { if (l.saved) copy(url(l), "Pay link"); else { setSaved(false); setChecking(false); setFresh(l); } }}>Copy link</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Theme.Provider value={`${theme} ${a.nested}`}>
        <LinkSheet link={detail} status={detail ? status[detail.box] : undefined} onClose={() => setDetail(null)}
          actions={detail && <div className={a.foot}>
            <button type="button" className={`${pill.quiet} ${a.quiet}`} onClick={() => recoveryFile(account, detail)}><DownloadSimple size={18} aria-hidden />Recovery file</button>
            <button type="button" className={`${pill.main} ${a.main}`} disabled={!ready(detail)} onClick={() => { if (detail.saved) copy(url(detail), "Pay link"); else { setDetail(null); setSaved(false); setChecking(false); setFresh(detail); } }}><LinkSimple size={18} weight="bold" aria-hidden />Copy link</button>
          </div>} />
        <LiveSheet open={!!fresh} onClose={() => setFresh(null)} title="Save the recovery file first" foot={fresh && (
          // One blue button: the next thing to do. Saving the file again stays at hand once it was saved once.
          <div className={a.foot}>
            {step > 0 && <button type="button" className={`${pill.quiet} ${a.quiet}`} onClick={save}><DownloadSimple size={18} aria-hidden />Save recovery file</button>}
            {step === 0 ? <button type="button" className={`${pill.main} ${a.main}`} onClick={save}><DownloadSimple size={18} weight="bold" aria-hidden />Save recovery file</button>
              : step === 1 ? (
                <label className={`${pill.main} ${a.main} ${a.file}`}>
                  Check the saved file
                  <input type="file" accept="application/json,.json" className={a.hidden} onChange={(e) => confirm(fresh, e.target.files?.[0])} />
                </label>
              ) : (
                <button type="button" className={`${pill.main} ${a.main}`} disabled={!ready(fresh)} onClick={() => { copy(url(fresh), "Pay link"); setFresh(null); }}>
                  {!ready(fresh) ? "Setting up the link" : <><LinkSimple size={18} weight="bold" aria-hidden />Copy link for {fresh.label}</>}
                </button>
              )}
          </div>
        )}>
          <p className={a.lede}>You need it to get this link&apos;s money if Nest is offline.</p>
          <ol className={`${d.steps} ${a.steps}`}>
            {["Save the recovery file.", "Choose it again, so Nest can confirm it saved whole on this device.", "Copy the link and send it to your client."].map((text, i) => (
              <li key={i} data-done={i < step || undefined} data-doing={i === step || undefined}>
                <span className={d.tick}><Check size={12} weight="bold" aria-hidden /></span><span>{text}</span><b />
              </li>
            ))}
          </ol>
        </LiveSheet>
      </Theme.Provider>
    </div>
  );
}

const chain = createPublicClient({ chain: base, transport: http("https://mainnet.base.org") }); // straight to Base: Nest's server never learns what is paid out

/** One link: what its clients paid in, each payment, and what has reached the wallet. Which notes are paid is worked out
 * here, from the link's secret, by asking Base whether each note's nullifier is spent: no server could tell anyone. */
function LinkSheet({ link, status, onClose, actions }: { link: Link | null; status?: Status[string]; onClose: () => void; actions: React.ReactNode }) {
  const [payments, setPayments] = useState<{ at: number; amount: number; tx: Hex }[] | null | false>(null); // null: loading, false: unread
  const [paid, setPaid] = useState<number | null>(null);
  const box = link?.box, notes = status?.notes ?? [];
  useEffect(() => {
    if (!box) return;
    setPayments(null);
    fetch(`/api/boxes/payments?box=${box}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => setPayments(j.payments ?? [])).catch(() => setPayments(false));
  }, [box]);
  useEffect(() => {
    if (!link || !POOL) return;
    if (!status) { setPaid(null); return; } // the link's notes are not known yet
    if (!notes.length) { setPaid(0); return; }
    setPaid(null);
    chain.multicall({ contracts: notes.map((n) => ({ address: POOL!, abi: poolAbi, functionName: "spent", args: [nullifierOf(BigInt(link.salt), n.i)] }) as const) })
      .then((rs) => setPaid(rs.every((r) => r.status === "success") ? rs.reduce((s, r, k) => s + (r.result ? notes[k].a : 0), 0) : null)).catch(() => setPaid(null));
  }, [box, notes.length, !!status]); // eslint-disable-line react-hooks/exhaustive-deps
  const inNotes = notes.reduce((s, n) => s + n.a, 0);
  return (
    <LiveSheet open={!!link} onClose={onClose} title={link?.label ?? ""} foot={link ? actions : undefined}>
      {link && (
        <>
          <div className={a.received}>
            <p>{status ? <Usdc value={status.received / 1e6} size={36} /> : <span className={a.dash} />}</p>
            <p>received through this link</p>
          </div>
          <dl className={a.facts}>
            <div><dt>Paid out to you</dt><dd>{paid === null ? <span className={a.dash} /> : <Usdc value={paid / 1e6} />}</dd></div>
            <div><dt>In the pool, to be paid out</dt><dd>{paid === null ? <span className={a.dash} /> : <Usdc value={(inNotes - paid) / 1e6} />}</dd></div>
            <div><dt>Waiting at the link</dt><dd>{status ? <Usdc value={status.waiting / 1e6} /> : <span className={a.dash} />}</dd></div>
          </dl>
          {payments === null ? <><span className={a.block} /><span className={a.block} /></> : payments === false ? <p className={a.muted}>This link&rsquo;s payments did not load. Close it and open it again.</p> : payments.length === 0 ? <p className={a.muted}>No payments yet.</p> : (
            <ul className={a.pays}>
              {payments.map((p) => (
                <li key={p.tx}>
                  <span>{new Date(p.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
                  <b><Usdc value={p.amount / 1e6} /></b>
                  <a href={`${BASESCAN}/tx/${p.tx}`} target="_blank" rel="noreferrer">Basescan<ArrowSquareOut size={14} aria-hidden /></a>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </LiveSheet>
  );
}
