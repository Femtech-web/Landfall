import { MethodNotFoundRpcError, type Transport, http } from "viem";

/**
 * An HTTP transport for QIE. QIE nodes implement eth_fillTransaction but fill `gas` with the intrinsic cost only,
 * without executing the call, so any contract write prepared through it runs out of gas (and a plain transfer only
 * works by luck). Refusing the method makes viem fall back to eth_estimateGas, which QIE answers correctly.
 */
export function qieHttp(url: string, options?: Parameters<typeof http>[1]): Transport {
  const inner = http(url, options);
  return (config) => {
    const transport = inner(config);
    return {
      ...transport,
      async request(args: { method: string; params?: unknown }) {
        if (args.method === "eth_fillTransaction") {
          throw new MethodNotFoundRpcError(new Error("eth_fillTransaction is not available: QIE returns intrinsic gas only"));
        }
        return transport.request(args as Parameters<typeof transport.request>[0]);
      },
    } as ReturnType<Transport>;
  };
}
