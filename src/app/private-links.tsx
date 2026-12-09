"use client";

import { useEffect, useState } from "react";
import { ArrowSquareOut, DownloadSimple, LinkSimple, CircleNotch } from "@phosphor-icons/react";
import { createPublicClient, http, toHex, type Hex } from "viem";
import { base } from "viem/chains";
import { copy, Notice, Sheet, Skeleton, toast, Usdc } from "./ui";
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
      .then((r) => (r.ok ? r.json() : [])).then((rows: { box: string; ready: boolean; received: number; waiting: number; notes: Note[] }[]) => setStatus((old) => Object.fromEntries(rows.map((r) => {
        const box = links.find((l) => l.box.toLowerCase() === r.box)?.box ?? r.box;
        // A sweep empties the box a few minutes before its notes are counted (safe block), so never show less than before.
        return [box, { ready: r.ready, received: Math.max(r.received, old[box]?.received ?? 0), waiting: r.waiting, notes: r.notes ?? old[box]?.notes ?? [] }];
      })))).catch(() => {});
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

  return (
    <div className="stack">
      {!live && <Notice tone="warning" title="Private payouts are paused. Payments wait at each link." />}
      <form className="stack-s" onSubmit={(e) => { e.preventDefault(); make(); }}>
        <label className="field">
          <span className="t-label">Client</span>
          <input value={label} onChange={(e) => setLabel(e.target.value.slice(0, 40))} placeholder="Their name or company" autoComplete="off" />
        </label>
        <label className="check">
          <input type="checkbox" checked={prompt} onChange={(e) => setPrompt(e.target.checked)} />
          <span>Pay out the same day
            <span className="check-note">Easier for a client to match payouts to you. By default, up to 7 days.</span>
          </span>
        </label>
        <div><button className="btn btn-secondary btn-s" type="submit" disabled={!live || !label.trim() || busy} data-loading={busy}>
          {busy ? <CircleNotch className="icon spin" size={16} weight="bold" aria-hidden /> : <LinkSimple className="icon" size={16} weight="bold" aria-hidden />}Make a link
        </button></div>
      </form>
      {links.length > 0 && (
        <ul className="links">
          {links.map((l) => (
            <li key={l.box} className="row">
              <button className="grow row-btn" onClick={() => setDetail(l)} aria-label={`${l.label}: payments and payouts`}>
                <span>{l.label}</span>
                <span className="muted t-body-sm">{status[l.box]?.received ? <><Usdc value={status[l.box].received / 1e6} size={14} /> received{status[l.box].waiting >= 10_000 && <>, <Usdc value={status[l.box].waiting / 1e6} size={14} /> waiting</>}</> : ready(l) ? "Ready" : "Setting up"}</span>
              </button>
              <span className="row">
                <button className="link-btn" onClick={() => recoveryFile(account, l)}>Recovery file</button>
                <button className="btn btn-secondary btn-s" disabled={!ready(l)} onClick={() => { if (l.saved) copy(url(l), "Pay link"); else { setSaved(false); setChecking(false); setFresh(l); } }}>Copy link</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <LinkSheet link={detail} status={detail ? status[detail.box] : undefined} onClose={() => setDetail(null)}
        actions={detail && <>
          <button className="btn btn-secondary" disabled={!ready(detail)} onClick={() => { if (detail.saved) copy(url(detail), "Pay link"); else { setDetail(null); setSaved(false); setChecking(false); setFresh(detail); } }}><LinkSimple className="icon" size={18} weight="bold" aria-hidden />Copy link</button>
          <button className="link-btn" onClick={() => recoveryFile(account, detail)}>Recovery file</button>
        </>} />
      <Sheet open={!!fresh} onOpenChange={(o) => { if (!o) setFresh(null); }} title="Save the recovery file first">
        <div className="stack-s">
          <p className="t-body-sm">You need it to get this link&apos;s money if Nest is offline.</p>
          <ol className="howto">
            <li data-done={checking || undefined}>Save the recovery file.</li>
            <li data-done={saved || undefined}>Choose it again, so Nest can confirm it saved whole on this device.</li>
            <li>Copy the link and send it to your client.</li>
          </ol>
          <div className="row">
            <button className="btn btn-primary" onClick={() => { recoveryFile(account, fresh!); setChecking(true); }}>
              <DownloadSimple className="icon" size={18} weight="bold" aria-hidden />Save recovery file
            </button>
            {checking && !saved && (
              <label className="btn btn-secondary">
                Check the saved file
                <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => confirm(fresh!, e.target.files?.[0])} />
              </label>
            )}
            <button className="btn btn-secondary" disabled={!saved || !fresh || !ready(fresh)} onClick={() => { copy(url(fresh!), "Pay link"); setFresh(null); }}>
              {saved && fresh && !ready(fresh)
                ? <><CircleNotch className="icon spin" size={18} weight="bold" aria-hidden />Setting up the link</>
                : <><LinkSimple className="icon" size={18} weight="bold" aria-hidden />Copy link for {fresh?.label}</>}
            </button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}

const chain = createPublicClient({ chain: base, transport: http("https://mainnet.base.org") }); // straight to Base: Nest's server never learns what is paid out

/** One link: what its clients paid in, each payment, and what has reached the wallet. Which notes are paid is worked out
 * here, from the link's secret, by asking Base whether each note's nullifier is spent: no server could tell anyone. */
function LinkSheet({ link, status, onClose, actions }: { link: Link | null; status?: Status[string]; onClose: () => void; actions: React.ReactNode }) {
  const [payments, setPayments] = useState<{ at: number; amount: number; tx: Hex }[] | null>(null);
  const [paid, setPaid] = useState<number | null>(null);
  const box = link?.box, notes = status?.notes ?? [];
  useEffect(() => {
    if (!box) return;
    setPayments(null);
    fetch(`/api/boxes/payments?box=${box}`).then((r) => r.json()).then((j) => setPayments(j.payments ?? [])).catch(() => setPayments([]));
  }, [box]);
  useEffect(() => {
    if (!link || !POOL) return;
    if (!notes.length) { setPaid(0); return; }
    setPaid(null);
    chain.multicall({ contracts: notes.map((n) => ({ address: POOL!, abi: poolAbi, functionName: "spent", args: [nullifierOf(BigInt(link.salt), n.i)] }) as const) })
      .then((rs) => setPaid(rs.reduce((s, r, k) => s + (r.status === "success" && r.result ? notes[k].a : 0), 0))).catch(() => setPaid(null));
  }, [box, notes.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const inNotes = notes.reduce((s, n) => s + n.a, 0);
  return (
    <Sheet open={!!link} onOpenChange={(o) => !o && onClose()} title={link?.label ?? ""}>
      {link && (
        <>
          <div className="stock-head">
            <span className="t-stat-hero"><Usdc value={(status?.received ?? 0) / 1e6} size={36} /></span>
            <span className="t-body-sm muted">received through this link</span>
          </div>
          <dl className="facts-grid">
            <div><dt>Paid out to you</dt><dd>{paid === null ? <Skeleton w={64} h={16} /> : <Usdc value={paid / 1e6} />}</dd></div>
            <div><dt>In the pool, to be paid out</dt><dd>{paid === null ? <Skeleton w={64} h={16} /> : <Usdc value={(inNotes - paid) / 1e6} />}</dd></div>
            <div><dt>Waiting at the link</dt><dd><Usdc value={(status?.waiting ?? 0) / 1e6} /></dd></div>
          </dl>
          {payments === null ? <div className="stack-s"><Skeleton h={36} /><Skeleton h={36} /></div> : payments.length === 0 ? <p className="t-body-sm muted">No payments yet.</p> : (
            <ul className="link-pays">
              {payments.map((p) => (
                <li key={p.tx}>
                  <span>{new Date(p.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
                  <span className="t-data"><Usdc value={p.amount / 1e6} /></span>
                  <a className="link" href={`${BASESCAN}/tx/${p.tx}`} target="_blank" rel="noreferrer">Basescan<ArrowSquareOut className="icon" size={14} aria-hidden /></a>
                </li>
              ))}
            </ul>
          )}
          <div className="row">{actions}</div>
        </>
      )}
    </Sheet>
  );
}
