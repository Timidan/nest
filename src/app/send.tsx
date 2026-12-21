"use client";

// Send: move USDC or a stock token out of the user's own wallet. The user approves each send in their Base Account
// with their passkey; Nest never moves funds. USDC goes through Base Pay, which pays the gas, so a wallet with no ETH
// can still send it. A stock token is a plain token transfer from the wallet, which needs a little ETH on Base for gas.
import { concat, createPublicClient, encodeFunctionData, http, isAddress, parseAbi, parseUnits, type Hex } from "viem";
import { base } from "viem/chains";
import { Said } from "./ui";
import { builderSuffix } from "@/lib/chain";
import { STOCKS } from "@/lib/stocks";

const transferAbi = parseAbi(["function transfer(address to, uint256 amount) returns (bool)"]);
const chain = createPublicClient({ chain: base, transport: http("https://mainnet.base.org") });
/** The wallet's ETH on Base, which a stock send spends on gas. */
export const ethOf = (account: Hex) => chain.getBalance({ address: account });
export const NO_ETH = "Sending a stock needs a little ETH on Base for gas. This wallet has none.";

/** One send from the user's wallet. USDC goes through Base Pay; a stock token is a transfer the wallet signs. */
export async function sendAsset({ account, asset, amount, to, sendTx }: {
  account: Hex; asset: string; amount: string; to: Hex;
  sendTx: (tx: { from: Hex; to: Hex; data: Hex }) => Promise<unknown>;
}) {
  if (!isAddress(to) || to.toLowerCase() === account.toLowerCase()) throw new Said("Enter another Base address.");
  if (asset === "USDC") {
    if (!/^\d+(\.\d{1,2})?$/.test(amount) || !(Number(amount) > 0)) throw new Said("Enter an amount in dollars and cents."); // Base Pay takes cents
    const { pay } = await import("@base-org/account/browser");
    const suffix = builderSuffix();
    await pay({ amount, to, ...(suffix !== "0x" ? { dataSuffix: suffix } : {}) });
    return;
  }
  const token = STOCKS.find((s) => s.ticker === asset)?.token;
  if (!token || !/^\d+(\.\d{1,8})?$/.test(amount) || !(Number(amount) > 0)) throw new Said("Enter an amount, up to 8 decimals."); // stock tokens have 8 decimals
  const data = concat([encodeFunctionData({ abi: transferAbi, functionName: "transfer", args: [to, parseUnits(amount, 8)] }), builderSuffix()]);
  await sendTx({ from: account, to: token, data });
}
