import { useSyncExternalStore } from "react";

import { NETWORKS, type NetworkKey, type NetworkProfile } from "../config/networks";

const KEY = "landfall.network";
const listeners = new Set<() => void>();

function initial(): NetworkKey {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "mainnet" && NETWORKS.mainnet.deployed) return "mainnet";
  } catch {
    // Storage unavailable: start in the sandbox.
  }
  return "testnet";
}

let current: NetworkKey = typeof window === "undefined" ? "testnet" : initial();

export function setNetwork(key: NetworkKey) {
  if (key === current) return;
  current = key;
  try {
    localStorage.setItem(KEY, key);
  } catch {
    // Not remembered across visits; the switch still applies.
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useNetwork(): NetworkProfile {
  const key = useSyncExternalStore(subscribe, () => current, () => current);
  return NETWORKS[key];
}
