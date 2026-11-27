import {
  type Address,
  BaseError,
  ContractFunctionRevertedError,
  type PublicClient,
  getAddress,
  isAddress,
  parseAbi,
  zeroAddress,
} from "viem";

import { NetworkUnavailable } from "./chain.js";

const metadataAbi = parseAbi(["function resolveMetadata(string domain, string key) view returns (string)"]);

export class NameNotResolved extends Error {
  override readonly name = "NameNotResolved";
}

/**
 * Resolve a QIE ID exactly as the executor will at settlement (free-ID contract, then paid-ID contract; a revert,
 * "" or the zero address means not found), on every endpoint. The result is what the depositor sees and binds.
 * An endpoint that cannot be reached is NetworkUnavailable, never "not found".
 */
export async function resolveQieName(
  clients: PublicClient[],
  qieIds: { free: Address; paid: Address },
  name: string,
): Promise<Address> {
  const results = await Promise.all(clients.map((client) => resolveOn(client, qieIds, name)));
  const first = results[0];
  if (!first || results.some((r) => r !== first)) throw new NameNotResolved(`${name} did not resolve consistently`);
  return first;
}

async function resolveOn(client: PublicClient, qieIds: { free: Address; paid: Address }, name: string) {
  for (const contract of [qieIds.free, qieIds.paid]) {
    try {
      const value = await client.readContract({
        address: contract,
        abi: metadataAbi,
        functionName: "resolveMetadata",
        args: [name, "evm"],
      });
      if (isAddress(value, { strict: false }) && getAddress(value) !== zeroAddress) return getAddress(value);
    } catch (error) {
      const reverted = error instanceof BaseError && error.walk((e) => e instanceof ContractFunctionRevertedError);
      if (!reverted) throw new NetworkUnavailable(`QIE ID lookup failed: ${(error as Error).message}`);
    }
  }
  throw new NameNotResolved(`${name} is not a QIE ID`);
}
