/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_RELAYER_TESTNET?: string;
  readonly VITE_RELAYER_MAINNET?: string;
  readonly VITE_RELAYER_TESTNET_DEPART?: string;
  readonly VITE_RELAYER_MAINNET_DEPART?: string;
}
