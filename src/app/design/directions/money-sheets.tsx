"use client";

import {
  useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode,
} from "react";
import { Drawer } from "@base-ui/react/drawer";
import NumberFlow from "@number-flow/react";
import {
  Backspace, Check, Copy, PencilSimple, ShareNetwork, Trash, X,
} from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { renderSVG } from "uqr";
import { nameProblem, tidyName } from "@/lib/payname";
import { toast, walletError } from "../../ui";
import { ROWS, SAMPLE, short, usd } from "./data";
import { Hint, PayInput, Seg } from "./shared";
import { LiveNotice, pill } from "./parts";
import d from "./d4.module.css";
import r from "./rule-sheet.module.css";
import s from "./money-sheets.module.css";

type Props = {
  open: boolean;
  onClose: () => void;
  theme: string;
};

/** Add money on a real account: its own address, and anything the app adds under it. */
export type AddReal = { address: string; note?: ReactNode; privately?: () => void }; // privately: opens a private pay link instead
/** Send on a real account: what it holds, who it may send to, and the wallet's own send. */
export type SendReal = {
  assets: { id: string; label: string; max: number; decimals: number }[]; // USDC first, then the stock tokens held
  check: (to: string) => string | undefined; // why this recipient cannot be used, if it cannot
  fee: (asset: string) => string;
  send: (a: { asset: string; amount: string; to: string }) => Promise<void>; // the wallet approves; throws when refused
};
/** Pay link on a real account: its public link, and its private links when the account can make them. */
export type LinkReal = {
  address: string; url: string;
  mode: "public" | "private"; onMode: (m: "public" | "private") => void;
  privateLinks?: ReactNode; // absent: no private links for this account
  off?: ReactNode; // shown in place of the link while the rule is off
  name: string; onName: (name: string) => Promise<string>; // the name on the public link, "" for none; the wallet signs a change, and what it did comes back in words
};

const available = ROWS[0].cashAfter;
const plain = (n: number, decimals: number) => n.toFixed(decimals).replace(/\.?0+$/, "");
const price = (n: number) => usd(n, Number.isInteger(n) ? 0 : 2);
const spring = { type: "spring", stiffness: 420, damping: 32 } as const;

function Sheet({ open, onClose, theme, title, children }: Props & {
  title: string;
  children: ReactNode;
}) {
  return (
    <Drawer.Root
      open={open}
      onOpenChange={next => { if (!next) onClose(); }}
    >
      <Drawer.Portal>
        <Drawer.Backdrop className={`${d.scrim} ${r.scrim}`} />

        <Drawer.Viewport className={d.sheetView}>
          <Drawer.Popup
            className={`${theme} ${d.sheet} ${r.sheet} ${s.sheet}`}
          >
            <header className={r.head}>
              <div className={d.grab} aria-hidden />

              <Drawer.Title className={d.sheetTitle}>
                {title}
              </Drawer.Title>

              <Drawer.Close
                className={r.close}
                aria-label={`Close ${title}`}
              >
                <X size={20} aria-hidden />
              </Drawer.Close>
            </header>

            {children}
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

// The portal unmounts the draft after the drawer finishes closing.
function Flow({
  open, onClose, children, label, disabled, done, toast,
  detail, next, back, tools, act,
}: {
  /** The real thing the last button does. It is awaited: when it throws, the sheet stays as it was. */
  act?: () => Promise<void>;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  label: string;
  disabled: boolean;
  done: string;
  toast: string;
  detail?: string;
  next?: () => void;
  back?: () => void;
  tools?: ReactNode;
}) {
  const still = useReducedMotion();
  const [phase, setPhase] = useState<
    "edit" | "sent" | "full" | "fold"
  >("edit");

  const complete = phase !== "edit";
  const fold = phase === "fold";
  const close = useEffectEvent(onClose);
  const [busy, setBusy] = useState(false);
  const finish = () => setPhase(detail && !still ? "sent" : "full");
  async function run() {
    if (!act) return finish();
    setBusy(true);
    try { await act(); finish(); } catch { /* refused or failed: said by the caller */ } finally { setBusy(false); }
  }

  useEffect(() => {
    if (!open || !complete) return;

    const timer = window.setTimeout(() => {
      if (phase === "sent") setPhase("full");
      else if (phase === "full" && !still) setPhase("fold");
      else close();
    }, phase === "sent" ? 480 : phase === "full" ? 1900 : 200);

    return () => clearTimeout(timer);
  }, [open, complete, phase, still]);

  return (
    <>
      <div
        className={`${r.body} ${s.scroll}`}
        inert={complete}
        data-base-ui-swipe-ignore=""
      >
        {children}
      </div>

      {tools ?? (
        <footer
          className={`${r.footer} ${s.actions}`}
          data-base-ui-swipe-ignore=""
        >
          <div className={r.toasts} role="status" aria-atomic="true">
            {complete && (
              <motion.div
                className={`${r.stack} ${s.stack}`}
                initial={still ? false : { y: 12, scale: .96 }}
                animate={{
                  y: fold ? 10 : 0,
                  opacity: fold ? 0 : 1,
                }}
                transition={
                  still ? { duration: 0 } :
                  fold ? { duration: .18 } : spring
                }
              >
                <motion.b
                  layout={still ? false : "position"}
                  transition={spring}
                >
                  {toast}
                </motion.b>

                {detail && phase !== "sent" && (
                  <motion.span
                    initial={still ? false : { y: 12, scale: .96 }}
                    animate={{ y: 0, scale: 1 }}
                    transition={spring}
                  >
                    {detail}
                  </motion.span>
                )}
              </motion.div>
            )}
          </div>

          {back && !complete && (
            <button type="button" onClick={back}>
              Back
            </button>
          )}

          <motion.button
            type="button"
            className={`${r.save} ${s.primary}`}
            disabled={disabled || complete || busy}
            whileTap={still ? undefined : {
              scaleX: 1.01,
              scaleY: .97,
            }}
            onClick={next ?? run}
          >
            {complete ? (
              <>
                {/* Reveal a stationary Phosphor check through a moving window. */}
                <motion.span
                  className={r.window}
                  initial={still ? false : { x: "-100%" }}
                  animate={{ x: "0%" }}
                  transition={{ duration: .3, ease: "easeOut" }}
                >
                  <motion.span
                    initial={still ? false : { x: "100%" }}
                    animate={{ x: "0%" }}
                    transition={{ duration: .3, ease: "easeOut" }}
                  >
                    <Check size={24} weight="bold" aria-hidden />
                  </motion.span>
                </motion.span>
                {done}
              </>
            ) : busy ? "Waiting for your wallet" : label}
          </motion.button>
        </footer>
      )}
    </>
  );
}

function Keypad({ text, set, send = false, max = available, decimals = 2, unit }: {
  text: string;
  set: (v: string) => void;
  send?: boolean;
  /** The most that can be entered when sending, how many decimals the asset takes, and its name when it is not dollars. */
  max?: number;
  decimals?: number;
  unit?: string;
}) {
  const still = useReducedMotion();
  const fraction = text.split(".")[1];
  const over = send && Number(text) > max;
  const shape = new RegExp(`^\\d{1,7}(\\.\\d{0,${decimals}})?$`);

  function press(key: string) {
    if (key === "Backspace") return set(text.slice(0, -1));

    const raw = (text || "0") + key;
    const value = raw.replace(/^0(?=\d)/, "");

    if (shape.test(value)) set(value);
  }

  return (
    <div
      className={s.pad}
      onKeyDown={e => {
        if (
          !e.ctrlKey && !e.metaKey && !e.altKey &&
          /^(\d|\.|Backspace)$/.test(e.key)
        ) {
          e.preventDefault();
          press(e.key);
        }
      }}
    >
      <output className={s.amount} data-long={text.length > 7}>
        <NumberFlow
          value={Number(text)}
          locales="en-US"
          prefix={unit ? "" : "$"}
          format={{
            minimumFractionDigits: fraction?.length ?? 0,
            maximumFractionDigits: decimals,
          }}
          suffix={`${fraction === "" ? "." : ""}${unit ? ` ${unit}` : ""}`}
          animated={!still}
          transformTiming={{
            duration: 240,
            easing: "cubic-bezier(.2,.8,.2,1)",
          }}
        />
      </output>

      <div className={s.presets}>
        {send ? (
          <>
            <span role="status" data-over={over}>
              {over ? "Over balance" : "Available"} · {unit ? `${plain(max, 5)} ${unit}` : price(max)}
            </span>

            <button
              type="button"
              onClick={() => set(plain(max, decimals))}
            >
              Max
            </button>
          </>
        ) : [50, 100, 500].map(n => (
          <button
            type="button"
            key={n}
            onClick={() => set(String(n))}
          >
            {price(n)}
          </button>
        ))}
      </div>

      <div className={s.keys} role="group" aria-label="Amount in dollars">
        {[..."123456789.0", "Backspace"].map(k => (
          <button
            key={k}
            type="button"
            onClick={() => press(k)}
            aria-label={
              k === "Backspace" ? "Delete digit" :
              k === "." ? "Decimal point" : k
            }
          >
            {k === "Backspace" ? (
              <Backspace size={24} aria-hidden />
            ) : k}
          </button>
        ))}
      </div>
    </div>
  );
}

function QR({ value, label }: {
  value: string;
  label: string;
}) {
  const svg = useMemo(
    () => renderSVG(value, { border: 4, ecc: "M" }),
    [value],
  );

  return (
    <div
      className={s.qr}
      role="img"
      aria-label={label}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

function CopyBar({ value, share = false }: {
  value: string;
  share?: boolean;
}) {
  const [status, setStatus] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("Copied");
    } catch {
      field.current?.select();
      setStatus("Select and copy the text above.");
    }
  }

  async function sendLink() {
    if (!navigator.share) return copy();

    try {
      await navigator.share({
        title: "Pay with Nest",
        url: value,
      });
      setStatus("Shared");
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        setStatus("Use Copy to share this link.");
      }
    }
  }

  return (
    <footer
      className={`${r.footer} ${s.bar}`}
      data-base-ui-swipe-ignore=""
    >
      <textarea
        rows={2}
        ref={field}
        aria-label={share ? "Pay link" : "Wallet address"}
        readOnly
        value={value}
        onFocus={e => e.currentTarget.select()}
      />

      <div className={s.actions}>
        <button
          type="button"
          className={`${r.save} ${s.primary}`}
          onClick={copy}
        >
          <Copy size={20} aria-hidden />
          Copy
        </button>

        {share && (
          <button type="button" onClick={sendLink}>
            <ShareNetwork size={20} aria-hidden />
            Share
          </button>
        )}
      </div>

      <p role="status">{status}</p>
    </footer>
  );
}

export function AddMoneySheet(props: Props & { real?: AddReal }) {
  return (
    <Sheet {...props} title="Add money">
      <Add {...props} />
    </Sheet>
  );
}

function Add({ open, onClose, real }: Props & { real?: AddReal }) {
  const [way, setWay] = useState<"wallet" | "address">("wallet");
  const [text, set] = useState("");
  const amount = Number(text);

  if (real) return ( // a real account is funded at its own address: nothing here pulls money from another wallet
    <Flow open={open} onClose={onClose} label="" disabled done="" toast="" tools={<CopyBar value={real.address} />}>
      <div className={s.deposit}>
        <LiveNotice tone="warning" title="Public on Base: anyone can see this deposit, who sent it and your balance."
          action={real.privately && <button type="button" className={pill.quiet} onClick={real.privately}>Private link</button>} />
        <QR value={real.address} label="QR code for your Base address" />

        <p>
          <Hint className={r.hint} label="Choose Base as the transfer network in the sending wallet.">
            Base network only.
          </Hint>{" "}
          USDC sent on another network does not arrive.
        </p>

        {real.note}
      </div>
    </Flow>
  );

  return (
    <Flow
      open={open}
      onClose={onClose}
      label={`Add ${price(amount)}`}
      disabled={!amount}
      done="Added"
      toast={`Added ${price(amount)}`}
      tools={way === "address" ? (
        <CopyBar value={SAMPLE} />
      ) : undefined}
    >
      <Seg
        className={s.seg}
        label="How to add money"
        value={way}
        onChange={setWay}
        options={[
          ["wallet", "From a wallet"],
          ["address", "To your address"],
        ]}
      />

      {way === "wallet" ? (
        <Keypad text={text} set={set} />
      ) : (
        <div className={s.deposit}>
          <QR value={SAMPLE} label="QR code for your Base address" />

          <p>
            <Hint
              className={r.hint}
              label="Choose Base as the transfer network in the sending wallet."
            >
              Base network only.
            </Hint>{" "}
            USDC sent on another network does not arrive.
          </p>
        </div>
      )}
    </Flow>
  );
}

const recent = [
  { name: "Kora Studio", initials: "KS", to: "kora.base.eth" },
  { name: "Tobi Adeyemi", initials: "TA", to: "tobi.base.eth" },
];

const steps = ["Amount", "To", "Review"];

export function SendSheet(props: Props & { real?: SendReal }) {
  return (
    <Sheet {...props} title="Send">
      <Send {...props} />
    </Sheet>
  );
}

function Send({ open, onClose, real }: Props & { real?: SendReal }) {
  const still = useReducedMotion();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(0);
  const [text, set] = useState("");
  const [who, setWho] = useState("");
  const panel = useRef<HTMLDivElement>(null);

  const [asset, setAsset] = useState("USDC");
  const held = real?.assets.find(a => a.id === asset) ?? real?.assets[0];
  const unit = held && held.decimals !== 2 ? held.label : undefined; // dollars need no name
  const max = held?.max ?? available;
  const show = (n: number) => unit ? `${plain(n, held!.decimals)} ${unit}` : price(n); // every decimal the transfer will carry
  // The chosen asset went (sold or sent elsewhere) while the sheet was open: start again at the amount, so a refresh can
  // never turn a stock send into a USDC send.
  useEffect(() => {
    if (real && !real.assets.some(a => a.id === asset)) { setAsset(real.assets[0]?.id ?? "USDC"); set(""); setDir(0); setStep(0); }
  }, [real, asset]);

  const amount = Number(text);
  const to = who.trim().toLowerCase();
  const known = real ? undefined : recent.find(person => person.to === to);
  const address = /^0x[\da-f]{40}$/.test(to);
  const refused = real && to ? real.check(who.trim()) : undefined;

  const valid = real ? !!to && !refused : address
    ? to !== SAMPLE && !/^0x0+$/.test(to)
    : /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.base\.eth$/.test(to);

  const name = known?.name ?? (
    address ? short(who.trim()) : to
  );

  function move(by: number) {
    setDir(by);
    setStep(step + by);
  }

  useEffect(() => {
    if (dir) panel.current?.focus();
  }, [step, dir]);

  return (
    <Flow
      open={open}
      onClose={onClose}
      done="Sent"
      toast="Sent"
      detail={`${show(amount)} to ${name}`}
      back={step ? () => move(-1) : undefined}
      next={step < 2 ? () => move(1) : undefined}
      act={real && held?.id === asset ? () => real.send({ asset: held.id, amount: plain(amount, held.decimals), to: who.trim() }) : undefined} // "25." was typed as 25
      label={
        step === 0 ? "Next" :
        step === 1 ? "Review" :
        `Send ${show(amount)}`
      }
      disabled={
        !amount || amount > max || (step > 0 && !valid)
      }
    >
      <motion.div
        ref={panel}
        key={step}
        tabIndex={-1}
        role="group"
        aria-label={steps[step]}
        className={s.step}
        initial={still || !dir ? false : { x: dir * 32 }}
        animate={{ x: 0 }}
        transition={{ duration: .24, ease: [.2, .8, .2, 1] }}
      >
        <ol className={s.steps}>
          {steps.map((word, i) => (
            <li key={word} aria-current={step === i ? "step" : undefined}>
              {word}
            </li>
          ))}
        </ol>

        {step === 0 ? (
          <>
            {real && real.assets.length > 1 && (
              <label className={s.asset}>
                <span>Send</span>
                <select value={held!.id} onChange={e => { setAsset(e.target.value); set(""); }}>
                  {real.assets.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
                </select>
              </label>
            )}
            <Keypad text={text} set={set} send max={max} decimals={held?.decimals} unit={unit} />
          </>
        ) : step === 1 ? (
          <div className={s.fields}>
            <span>
              {real ? "Address on Base" : <>Address or{" "}
              <Hint
                className={r.hint}
                label="A readable name for a Base address, like tobi.base.eth."
              >
                Basename
              </Hint></>}
            </span>

            <input
              aria-label={real ? "Address on Base" : "Address or Basename"}
              placeholder={real ? "0x…" : "0x… or name.base.eth"}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={who}
              maxLength={72}
              onChange={e => setWho(e.target.value)}
              aria-invalid={!!to && !valid}
            />

            {to && !valid && (
              <p role="status" className={s.error}>
                {refused ?? (to === SAMPLE
                  ? "Choose another wallet."
                  : "Enter a recipient’s address or name.base.eth.")}
              </p>
            )}

            {!real && <><h3>Recent</h3>

            <div className={s.recent}>
              {recent.map(({ name, to: id, initials }, i) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={to === id}
                  onClick={() => setWho(id)}
                >
                  <motion.span
                    aria-hidden
                    initial={still ? false : {
                      x: i ? -58 : 58,
                      scale: .85,
                    }}
                    animate={{
                      x: 0,
                      scale: 1,
                      y: still ? 0 : [0, -7, 0],
                    }}
                    transition={still ? { duration: 0 } : {
                      ...spring,
                      delay: i * .045,
                      y: { type: "tween", duration: .32 },
                    }}
                  >
                    {initials}
                  </motion.span>

                  {name}
                </button>
              ))}
            </div></>}
          </div>
        ) : (
          <dl className={s.review}>
            <div>
              <dt>You send</dt>
              <dd>{show(amount)}</dd>
            </div>

            <div>
              <dt>To</dt>
              <dd>
                {known && <b>{known.name}<br /></b>}
                {who.trim()}
              </dd>
            </div>

            <div>
              <dt>
                <Hint
                  className={r.hint}
                  label="The cost of processing the transfer on Base."
                >
                  Network fee
                </Hint>
              </dt>
              <dd>{real && held ? real.fee(held.id) : "Paid by Nest"}</dd>
            </div>

            <div>
              <dt>You keep</dt>
              <dd>
                {unit ? show(Math.max(0, max - amount)) : price((max * 100 - Math.round(amount * 100)) / 100)}
              </dd>
            </div>
          </dl>
        )}
      </motion.div>
    </Flow>
  );
}

type Privacy = "private" | "public";
const mask = (a: string) => `${a.slice(0, 6)} •••••• ${a.slice(-4)}`;

function Visibility({ value, change, address = SAMPLE }: {
  value: Privacy;
  change: (v: Privacy) => void;
  address?: string;
}) {
  const hidden = value === "private";
  const middle = address.slice(6, -4);

  return (
    <>
      <Seg
        className={s.seg}
        label="Wallet visibility"
        value={value}
        onChange={change}
        options={[
          ["public", "Public"],
          ["private", "Private"],
        ]}
      />

      <div className={s.wallet}>
        <Hint
          className={r.hint}
          label="Private hides your wallet address from the person paying you."
        >
          {hidden ? "Wallet hidden" : "Wallet visible"}
        </Hint>

        {/* Each middle digit sits behind its own shutter. They close left to
            right, towards Private, and open back the other way. */}
        <code
          role="img"
          aria-label={hidden ? mask(address) : address}
          data-hidden={hidden || undefined}
          style={{ "--n": middle.length - 1 } as CSSProperties}
        >
          {address.slice(0, 6)}
          {Array.from(middle, (digit, i) => (
            <span key={i} className={s.cell} style={{ "--i": i } as CSSProperties}>
              <span>{digit}</span>
              <span>•</span>
            </span>
          ))}
          {address.slice(-4)}
        </code>
      </div>
    </>
  );
}

export function PayLinkSheet(props: Props & { real?: LinkReal }) {
  const [links, setLinks] = useState([
    "Kora Studio",
    "Halden & Voss retainer",
  ]);

  return (
    <Sheet {...props} title="Pay link">
      <LinkContent
        {...props}
        links={links}
        remove={title => setLinks(old => old.filter(item => item !== title))}
      />
    </Sheet>
  );
}

/** The name a public pay link shows: one row until it is being changed. Emptied and saved, it is taken off. */
function LinkName({ name, onName }: Pick<LinkReal, "name" | "onName">) {
  const [text, setText] = useState<string | null>(null), [problem, setProblem] = useState(""), [busy, setBusy] = useState(false); // text: null while it is only shown
  const edited = useRef(false); // after a change, the keyboard goes back to the row it came from
  if (text === null) return (
    <div className={`${s.line} ${s.named}`}>
      Your name
      <button type="button" className={pill.quiet} autoFocus={edited.current} aria-label={name ? `Change your name, ${name}` : "Add your name"} onClick={() => { edited.current = true; setText(name); }}>
        {name ? <><span>{name}</span><PencilSimple size={16} aria-hidden /></> : "Add"}
      </button>
    </div>
  );
  const next = tidyName(text), same = next === name;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const wrong = (!same && next && nameProblem(next)) || "";
    setProblem(wrong);
    if (wrong || busy) return;
    if (same) return setText(null);
    setBusy(true);
    try { toast(await onName(next)); setText(null); } catch (e) { toast(walletError(e)); } finally { setBusy(false); }
  };
  return (
    <form className={s.name} onSubmit={save} noValidate>
      <label htmlFor="link-name">Your name</label>
      <div className={s.line}>
        <input id="link-name" autoFocus value={text} maxLength={40} autoComplete="organization" enterKeyHint="done" disabled={busy} aria-invalid={!!problem} aria-describedby="link-name-note"
          onChange={(e) => { setText(e.target.value); setProblem(""); }} />
        <button type="submit" className={pill.quiet} disabled={busy}>{busy ? "Sign…" : same ? "Cancel" : next ? "Save" : "Remove"}</button>
      </div>
      <p id="link-name-note" className={problem ? s.error : undefined} role="status">{problem || "Anyone can see it beside your wallet address."}</p>
    </form>
  );
}

// This runs inside Drawer.Portal. The gallery receives its own demo links.
function LinkContent({ open, onClose, links, remove, real }: Props & {
  links: string[];
  remove: (title: string) => void;
  real?: LinkReal;
}) {
  const still = useReducedMotion();
  const [amount, setAmount] = useState(0);
  const [note, setNote] = useState("");
  const [privacy, setPrivacy] = useState<Privacy>("private");

  const query = new URLSearchParams(location.search);
  const target = query.get("pay");
  const centsOk = Number(amount.toFixed(2)) === amount;

  const field = (
    <PayInput
      className={s.pay}
      label="Amount in dollars"
      value={amount}
      onChange={setAmount}
    />
  );

  const error = !centsOk && (
    <p className={s.error} role="status">
      Use up to two decimal places.
    </p>
  );

  if (real) { // the account's own link; the pay page reads an amount and nothing else
    const link = `${real.url}${amount && centsOk ? `?amount=${amount.toFixed(2)}` : ""}`;
    const hidden = real.mode === "private" && !!real.privateLinks;
    // Public sits on the left and Private on the right, as in the selector.
    // The leaving side is gone quickly so the two never read as one page.
    const side = (x: number) => ({
      initial: still ? false : { x, opacity: 0 },
      animate: {
        x: 0,
        opacity: 1,
        transition: still ? { duration: 0 } : {
          x: { duration: .34, ease: [.25, .7, .25, 1] as const },
          opacity: { duration: .16 },
        },
      },
      exit: still ? undefined : {
        x,
        opacity: 0,
        pointerEvents: "none" as const,
        transition: { x: { duration: .14, ease: "easeIn" as const }, opacity: { duration: .08, ease: "linear" as const } }, // fades first, so the two sides barely overlap
      },
    });
    return (
      <>
        <motion.div className={`${r.body} ${s.scroll}`} layoutScroll data-base-ui-swipe-ignore="">
          {(real.off || real.privateLinks) && (
            <div className={s.fields}>
              {real.off ?? <Visibility value={real.mode} change={real.onMode} address={real.address} />}
              {real.off && real.name && <LinkName name={real.name} onName={real.onName} /> /* a link already sent keeps working, so its name can still be changed */}
            </div>
          )}
          {!real.off && (
            <div className={s.swap}>
              <AnimatePresence initial={false} mode="popLayout">
                {hidden ? (
                  <motion.div key="private" className={s.slot} {...side(40)}>
                    {real.privateLinks}
                  </motion.div>
                ) : (
                  <motion.div key="public" className={`${s.fields} ${s.open}`} {...side(-40)}>
                    <LinkName name={real.name} onName={real.onName} />
                    <div className={s.line}>
                      Amount (optional)
                      {field}
                    </div>
                    {error}
                    {centsOk && <QR value={link} label="QR code for this pay link" />}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </motion.div>

        {!real.off && !hidden && centsOk && <CopyBar key={link} value={link} share />}
      </>
    );
  }

  if (target !== null) {
    const fixed = Number(query.get("amount"));
    const total = fixed || amount;

    const valid = (target === "private" || target === SAMPLE) &&
      (!query.has("amount") || (
        fixed > 0 &&
        fixed <= 1_000_000 &&
        Number(fixed.toFixed(2)) === fixed
      ));

    return (
      <Flow
        open={open}
        onClose={onClose}
        done="Paid"
        toast={`Paid ${price(total)}`}
        disabled={!valid || !total || !centsOk}
        label={valid ? `Pay ${price(total)}` : "Invalid link"}
      >
        <div className={s.fields}>
          <h3>Sample payment</h3>

          {valid && (
            <>
              <p>{target === "private" ? "Private" : SAMPLE}</p>
              <p>{query.get("for")}</p>

              {fixed ? (
                <b className={s.amount}>{price(fixed)}</b>
              ) : (
                <>
                  Amount
                  {field}
                  {error}
                </>
              )}
            </>
          )}
        </div>
      </Flow>
    );
  }

  const url = new URL(location.pathname, location.origin);

  url.searchParams.set("bare", "1");
  url.searchParams.set("pay", privacy === "private" ? "private" : SAMPLE);

  if (amount) url.searchParams.set("amount", amount.toFixed(2));
  if (note.trim()) url.searchParams.set("for", note.trim());

  url.hash = "0-app";

  return (
    <>
      <motion.div
        className={r.body}
        layoutScroll
        data-base-ui-swipe-ignore=""
      >
        <div className={s.fields}>
          <div className={s.line}>
            Amount (optional)
            {field}
          </div>

          {error}

          <label>
            What it’s for (optional)
            <input
              value={note}
              maxLength={64}
              onChange={e => setNote(e.target.value)}
            />
          </label>

          <Visibility value={privacy} change={setPrivacy} />

          {centsOk && (
            <QR value={url.href} label="QR code for this pay link" />
          )}

          <h3>Your links</h3>

          <ul className={s.links}>
            <AnimatePresence initial={false} mode="popLayout">
              {links.map(title => (
                <motion.li
                  key={title}
                  layout={still ? false : "position"}
                  exit={still ? undefined : {
                    opacity: 0,
                    scaleY: .08,
                  }}
                  transition={{ duration: still ? 0 : .18 }}
                  className={s.line}
                >
                  {title}

                  <button
                    type="button"
                    aria-label={`Remove ${title}`}
                    onClick={() => remove(title)}
                  >
                    <Trash size={18} aria-hidden />
                    Remove
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>

          {!links.length && <p role="status">No saved links</p>}
        </div>
      </motion.div>

      {centsOk && <CopyBar key={url.href} value={url.href} share />}
    </>
  );
}
