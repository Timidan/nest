"use client";

// The pay page to try on the design page (#0-pay, not served on the live site): the real component with a stand-in for
// the wallet and for Base, so every state can be walked through without a payment.
import { useMemo, useRef, useState } from "react";
import { encode } from "uqr";
import { Toaster } from "../../ui";
import { SAMPLE } from "./data";
import { ModelCtx, Page, SAMPLE_MODEL, useFlip } from "./d4";
import { PayRequest, type Kit } from "./pay-request";
import st from "./story.module.css";
import s from "./pay-request.module.css";

const LINKS = [["named", "With a name"], ["plain", "No name"], ["private", "Private link"], ["open", "No amount set"]] as const;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function PaySample({ depth, liquid }: { depth: 0 | 1 | 2; liquid: boolean }) {
  const { dark, flip } = useFlip(), [link, setLink] = useState<(typeof LINKS)[number][0]>("named"), [round, setRound] = useState(0), landed = useRef<number[]>([]); // what the sample's Base has seen arrive, one to a block
  const qr = useMemo(() => { const { size, data } = encode(SAMPLE, { border: 0, ecc: "M" }); return { size, path: data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join("") }; }, []);
  const q = new URLSearchParams(location.search); // ?end=cancel, failed, unsure, lost: how the stand-in wallet answers; ?name= and ?amount= try other requests
  const end = q.get("end"), sdk = useMemo(() => ({
    pay: async () => { await wait(1300); if (end === "cancel") throw Object.assign(new Error("User rejected the request"), { code: 4001 }); return { success: true, id: "sample", amount: "", to: SAMPLE }; },
    getPaymentStatus: async () => { await wait(2000); if (end === "unsure") throw new Error("no answer"); return { status: end === "failed" ? "failed" : end === "lost" ? "not_found" : "completed", id: "sample", message: "" }; },
  }) as unknown as Kit, [end]);
  const arrivals = async (_: string, from: string | null) => ({ block: `${landed.current.length}`, received: landed.current.slice(Number(from ?? Infinity)).reduce((a, b) => a + b, 0) });
  const go = (id: (typeof LINKS)[number][0]) => { landed.current = []; sessionStorage.removeItem(`nest.pay.${SAMPLE}.${id === "open" ? 0 : Number(q.get("amount")) || 1500}`); setLink(id); setRound((n) => n + 1); };
  return (
    <ModelCtx.Provider value={{ ...SAMPLE_MODEL, header: { nav: <></>, right: null } }}>
      <div className={s.wide}>
        <Page dark={dark} flip={flip} depth={depth} ground="plain" landing foot={false}>
          <PayRequest key={round} to={SAMPLE} name={link === "plain" ? "" : q.get("name") ?? "Ada Okafor"} hidden={link === "private"} asked={link === "open" ? 0 : Number(q.get("amount")) || 1500} qr={qr} sdk={sdk} arrivals={arrivals} liquid={liquid} />
          <div className={s.sample}><span>Sample link, nothing is sent</span>
            <div className={st.track} role="group" aria-label="Kind of link">{LINKS.map(([id, text]) => <button key={id} type="button" aria-pressed={link === id} onClick={() => go(id)}>{text}</button>)}</div>
            <button type="button" className={st.preview} onClick={() => { landed.current.push(500e6); }}>Show $500 arriving</button>
          </div>
        </Page>
        <Toaster />
      </div>
    </ModelCtx.Provider>
  );
}
