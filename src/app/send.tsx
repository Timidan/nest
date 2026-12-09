"use client";

// Send: move USDC or a stock token out of the user's own wallet. The user approves each send in their Base Account
// with their passkey; Nest never moves funds. USDC goes through Base Pay, which pays the gas, so a wallet with no ETH
// can still send it. A stock token is a plain token transfer from the wallet, which needs a little ETH on Base for gas.
import { useEffect, useState } from "react";
import { CircleNotch, PaperPlaneTilt } from "@phosphor-icons/react";
import { concat, createPublicClient, encodeFunctionData, http, isAddress, parseAbi, parseUnits, type Hex } from "viem";
import { base } from "viem/chains";
import { Sheet, TokenIcon, toast, Usdc, walletError } from "./ui";
import { builderSuffix } from "@/lib/chain";
import { STOCKS } from "@/lib/stocks";

type Asset = { ticker: string; units: number };
const chain = createPublicClient({ chain: base, transport: http("https://mainnet.base.org") });
const transferAbi = parseAbi(["function transfer(address to, uint256 amount) returns (bool)"]);

export function SendSheet({ open, onClose, account, usdc, stocks, sendTx, onSent }: {
  open: boolean; onClose: () => void; account: Hex; usdc: number; stocks: Asset[];
  sendTx: (tx: { from: Hex; to: Hex; data: Hex }) => Promise<unknown>; onSent: () => void;
}) {
  const [asset, setAsset] = useState("USDC");
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [eth, setEth] = useState<bigint | null>(null);
  useEffect(() => { if (open) chain.getBalance({ address: account }).then(setEth).catch(() => setEth(null)); }, [open, account]);

  const isUsdc = asset === "USDC";
  const decimals = isUsdc ? 2 : 8; // Base Pay takes cents; stock tokens have 8 decimals
  const max = isUsdc ? Math.floor(usdc * 100) / 100 : stocks.find((s) => s.ticker === asset)?.units ?? 0;
  const shape = new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`);
  const amountOk = shape.test(amount) && Number(amount) > 0 && Number(amount) <= max;
  const toOk = isAddress(to) && to.toLowerCase() !== account.toLowerCase();
  const send = async () => {
    if (!amountOk || !toOk) return;
    setBusy(true);
    try {
      if (isUsdc) {
        const { pay } = await import("@base-org/account/browser");
        const suffix = builderSuffix();
        await pay({ amount, to: to as Hex, ...(suffix !== "0x" ? { dataSuffix: suffix } : {}) });
      } else {
        const token = STOCKS.find((s) => s.ticker === asset)!.token;
        const data = concat([encodeFunctionData({ abi: transferAbi, functionName: "transfer", args: [to as Hex, parseUnits(amount, 8)] }), builderSuffix()]);
        await sendTx({ from: account, to: token, data });
      }
      toast(`Sent ${amount} ${isUsdc ? "USDC" : `${asset}c`}`);
      setAmount(""); setTo("");
      onSent();
      onClose();
    } catch (e) {
      toast(walletError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()} title="Send">
      <div className="track" role="group" aria-label="What to send">
        {[{ ticker: "USDC", units: usdc }, ...stocks.filter((s) => s.units > 0)].map((s) => (
          <button key={s.ticker} aria-pressed={asset === s.ticker} onClick={() => { setAsset(s.ticker); setAmount(""); }}>
            <span className="with-token"><TokenIcon ticker={s.ticker} size={16} />{s.ticker === "USDC" ? "USDC" : `${s.ticker}c`}</span>
          </button>
        ))}
      </div>
      <label className="field">
        <span className="t-label">Amount</span>
        <span className="pay-amount">
          <TokenIcon ticker={asset} size={22} />
          <input inputMode="decimal" autoComplete="off" placeholder="0.00" value={amount} aria-invalid={amount !== "" && !amountOk} onChange={(e) => setAmount(e.target.value.replace(",", ".").trim())} />
          <button type="button" className="link-btn" onClick={() => setAmount(String(max))}>Max</button>
        </span>
        <span className="t-body-sm muted">{isUsdc ? <>You have <Usdc value={usdc} /></> : `You have ${max.toFixed(5)} ${asset}c`}</span>
        {amount !== "" && !amountOk && <span className="error">{Number(amount) > max ? "That is more than you have." : `Enter an amount, up to ${decimals} decimals.`}</span>}
      </label>
      <label className="field">
        <span className="t-label">To</span>
        <input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="0x…" autoComplete="off" spellCheck={false} aria-invalid={to !== "" && !toOk} />
        {to !== "" && !toOk && <span className="error">{to.toLowerCase() === account.toLowerCase() ? "That is this wallet." : "Enter a Base address that starts with 0x."}</span>}
      </label>
      {!isUsdc && eth === 0n && <p className="t-body-sm muted">Sending a stock token needs a little ETH on Base for gas. This wallet has none.</p>}
      <div>
        <button className="btn btn-primary" disabled={busy || !amountOk || !toOk} data-loading={busy} onClick={send}>
          {busy ? <CircleNotch className="icon spin" size={18} weight="bold" aria-hidden /> : <PaperPlaneTilt className="icon" size={18} weight="bold" aria-hidden />}
          {amountOk ? `Send ${amount} ${isUsdc ? "USDC" : `${asset}c`}` : "Send"}
        </button>
      </div>
    </Sheet>
  );
}
