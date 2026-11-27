import { DomainMismatch, NameNotResolved, NetworkUnavailable, QuoteRejected } from "@landfall/sdk";

import { walletErrorMessage } from "../../lib/wallet";

/** Every failure before signing leaves nothing signed or moved; say so, in plain words. */
export function friendlyError(error: unknown): string {
  if (error instanceof NameNotResolved) return `${error.message}. Check the spelling; nothing was signed.`;
  if (error instanceof NetworkUnavailable) return "A network is not answering right now. Nothing was signed; try again in a moment.";
  if (error instanceof DomainMismatch) return "The USDC this app is configured for does not match the token on-chain, so Landfall refuses to ask for a signature.";
  if (error instanceof QuoteRejected) return `The filler's quote fell outside Landfall's limits (${error.message}). Nothing was signed.`;
  const message = (error as Error)?.message ?? "";
  const rejected = /relayer \/v1\/\w+ failed: 422 (.*)/.exec(message);
  if (rejected) {
    try {
      return `The filler declined: ${JSON.parse(rejected[1]!).error}.`;
    } catch {
      return "The filler declined this request.";
    }
  }
  if (/Failed to fetch|NetworkError|fetch failed|relayer/i.test(message)) return "The relayer is not reachable. Nothing was signed.";
  return walletErrorMessage(error);
}
