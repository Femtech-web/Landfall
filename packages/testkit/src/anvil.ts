import { type ChildProcess, spawn } from "node:child_process";
import { createServer } from "node:net";

/** A local anvil chain with a fixed chain id, started per test file. */
export interface LocalChain {
  url: string;
  chainId: number;
  /** Advance block time and mine one block. */
  warp(seconds: number): Promise<void>;
  /** Mine empty blocks, as a live chain keeps doing between transactions. */
  mine(blocks: number): Promise<void>;
  stop(): void;
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, () => {
      const address = server.address();
      server.close(() => (typeof address === "object" && address ? resolve(address.port) : reject(new Error("no port"))));
    });
  });
}

async function rpc(url: string, method: string, params: unknown[] = []): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body = (await response.json()) as { result?: unknown; error?: { message: string } };
  if (body.error) throw new Error(body.error.message);
  return body.result;
}

export async function startChain(chainId: number): Promise<LocalChain> {
  const port = await freePort();
  const child: ChildProcess = spawn("anvil", ["--port", String(port), "--chain-id", String(chainId), "--silent"], {
    stdio: "ignore",
  });
  const url = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      await rpc(url, "eth_chainId");
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  return {
    url,
    chainId,
    async warp(seconds) {
      await rpc(url, "evm_increaseTime", [seconds]);
      await rpc(url, "evm_mine");
    },
    async mine(blocks) {
      await rpc(url, "anvil_mine", [`0x${blocks.toString(16)}`]);
    },
    stop() {
      child.kill();
    },
  };
}
