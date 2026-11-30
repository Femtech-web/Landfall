import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";

import { DEPARTS, NETWORKS } from "../config/networks";
import { setNetwork, useNetwork } from "../lib/network";
import { Segmented } from "../ui/Segmented";
import { Wordmark } from "./Logo";
import styles from "./Shell.module.css";
import { WalletButton } from "./WalletButton";

const NAV = [
  { to: "/app", label: "Send" },
  { to: "/activity", label: "Activity" },
  { to: "/recover", label: "Recover" },
  { to: "/transparency", label: "Transparency" },
  { to: "/docs", label: "Docs" },
];

export function NetworkSwitch() {
  const network = useNetwork();
  return (
    <Segmented
      size="sm"
      label="Network"
      value={network.key}
      onChange={setNetwork}
      options={[
        { value: "testnet", label: "Sandbox" },
        { value: "mainnet", label: "Mainnet", disabled: !NETWORKS.mainnet.deployed },
      ]}
    />
  );
}

function ModeBanner() {
  const network = useNetwork();
  return (
    <div className={`${styles.banner} ${network.testTokens ? styles.sandbox : styles.live}`}>
      <div className={`container ${styles.bannerInner}`}>
        <span className={styles.bannerDot} aria-hidden />
        {network.testTokens ? (
          <span>
            <strong>Testnet sandbox.</strong> {network.route}{DEPARTS[network.key] ? ", and back to Base Sepolia" : ""}. Test tokens with no value; QIE ID, QUSDC and apps are testnet stand-ins.
          </span>
        ) : (
          <span>
            <strong>Mainnet.</strong> {network.route}{DEPARTS[network.key] ? ", and back to Base" : ""}. Real USDC; Stage 1 caps apply.
          </span>
        )}
      </div>
    </div>
  );
}

export function Shell() {
  const location = useLocation();
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    setMenu(false);
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  return (
    <div className={styles.shell}>
      <a href="#main" className={styles.skip}>
        Skip to content
      </a>
      <header className={styles.header}>
        <div className={`container ${styles.headerInner}`}>
          <Link to="/" className={styles.brand} aria-label="Landfall home">
            <Wordmark />
          </Link>
          <nav className={`${styles.nav} ${menu ? styles.navOpen : ""}`} aria-label="Main">
            {NAV.map((item) => (
              <NavLink key={item.to} to={item.to} className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ""}`}>
                {item.label}
              </NavLink>
            ))}
            <div className={styles.mobileOnly}>
              <NetworkSwitch />
            </div>
          </nav>
          <div className={styles.actions}>
            <div className={styles.desktopOnly}>
              <NetworkSwitch />
            </div>
            <WalletButton />
            <button type="button" className={styles.menu} aria-expanded={menu} aria-label="Menu" onClick={() => setMenu(!menu)}>
              <span />
              <span />
            </button>
          </div>
        </div>
      </header>
      <ModeBanner />
      <AnimatePresence mode="wait">
        <motion.main
          id="main"
          key={location.pathname.split("/")[1] ?? ""}
          className={styles.main}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        >
          <Outlet />
        </motion.main>
      </AnimatePresence>
      <footer className={styles.footer}>
        <div className={`container ${styles.footerInner}`}>
          <div className={styles.footerBrand}>
            <Wordmark />
            <p>USDC from Base, Ethereum, Arbitrum or OP, finished on QIE. One signature, no bridge tabs, no gas token to find first.</p>
          </div>
          <div className={styles.footerCols}>
            <div>
              <p className="eyebrow">Product</p>
              <Link to="/app">Send</Link>
              <Link to="/recover">Recover an intent</Link>
              <Link to="/docs/widget">Widget</Link>
            </div>
            <div>
              <p className="eyebrow">Proof</p>
              <Link to="/transparency">Transparency</Link>
              <Link to="/docs/security">Security model</Link>
              <Link to="/tour">Guided tour</Link>
            </div>
            <div>
              <p className="eyebrow">Build</p>
              <Link to="/docs/sdk">SDK</Link>
              <Link to="/docs/integrations">Integrations</Link>
              <Link to="/docs">Documentation</Link>
            </div>
            <div>
              <p className="eyebrow">Contact</p>
              <a href="mailto:bossfemzy10@gmail.com">bossfemzy10@gmail.com</a>
              <a href="https://github.com/Femtech-web/Landfall" target="_blank" rel="noreferrer">GitHub</a>
              <a href="https://youtu.be/L5W-15oTZ_w" target="_blank" rel="noreferrer">Demo video</a>
            </div>
          </div>
        </div>
        <div className={`container ${styles.legal}`}>
          <span>Built for QIE Hackathon 3.0. Contracts have no owner and no upgrade path; see the security model for what you still trust.</span>
        </div>
      </footer>
    </div>
  );
}
