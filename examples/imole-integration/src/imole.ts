import { DEPLOYMENTS, HttpRelayer, QIE, type Quote, hostedConfig } from "@uselandfall/sdk";
import { type Address, createPublicClient, encodeAbiParameters, fallback, http, parseAbi, parseUnits } from "viem";

/** Imole's public demo kit. Its README invites small payments; this page never pays off a plan. */
export const PLAN_ID = 2;
export const AMOUNT = "0.2";
export const IMOLE: Address = QIE.imole;
export const ADAPTER: Address = DEPLOYMENTS.mainnet.qie.adapters.ImoleAdapter;
export const EXPLORER = QIE.explorer;

export const SOURCES = [
  { key: "base", label: "Base" },
  { key: "ethereum", label: "Ethereum" },
  { key: "arbitrum", label: "Arbitrum" },
  { key: "optimism", label: "OP Mainnet" },
] as const;
export type Source = (typeof SOURCES)[number]["key"];

const qie = createPublicClient({ transport: fallback(QIE.rpcUrls.map((url) => http(url, { timeout: 8_000 }))) });
const imoleAbi = parseAbi(["function kitStatus(uint256 planId) view returns (bool on, uint256 secondsLeft, uint256 percentPaid)"]);

export interface Kit {
  on: boolean;
  secondsLeft: bigint;
  percentPaid: bigint;
}

export async function kitStatus(): Promise<Kit> {
  const [on, secondsLeft, percentPaid] = await qie.readContract({ address: IMOLE, abi: imoleAbi, functionName: "kitStatus", args: [BigInt(PLAN_ID)] });
  return { on, secondsLeft, percentPaid };
}

// Quotes bind nothing, so a placeholder payer is enough to show a price before any wallet is connected.
const PRICING_DEPOSITOR: Address = "0x0000000000000000000000000000000000000001";

/** Landfall's live price for this payment, from the same relayer the widget uses. */
export function price(source: Source): Promise<Quote> {
  const { relayerUrl, endpoints } = hostedConfig("mainnet", source);
  return new HttpRelayer(relayerUrl).quote({
    srcChainId: endpoints.source.chainId,
    depositor: PRICING_DEPOSITOR,
    amountIn: parseUnits(AMOUNT, 6),
    action: { kind: "action", adapter: ADAPTER, data: encodeAbiParameters([{ type: "uint256" }], [BigInt(PLAN_ID)]), gasLimit: 250_000n },
  });
}
