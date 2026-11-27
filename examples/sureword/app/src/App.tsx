import { useMemo, useState } from "react";
import { Link, NavLink, Route, Routes, useNavigate } from "react-router";

import { LANDFALL_ORIGIN, NETWORKS, type NetworkKey, defaultNetwork } from "./lib/config.js";
import { CommitmentPage } from "./pages/Commitment.js";
import { Home } from "./pages/Home.js";
import { NewCommitment } from "./pages/New.js";
import { RecordPage } from "./pages/Record.js";
import { ReservePage } from "./pages/Reserve.js";
import { Review } from "./pages/Review.js";
import { NetworkContext, NetworkSwitch, Seal, WalletButton } from "./ui/kit.js";

export function App() {
  const [key, setKey] = useState<NetworkKey>(defaultNetwork);
  const navigate = useNavigate();
  const context = useMemo(
    () => ({
      network: NETWORKS[key],
      setNetwork: (k: NetworkKey) => {
        setKey(k);
        const url = new URL(location.href);
        url.searchParams.set("network", k);
        navigate(`${url.pathname}${url.search}${url.hash}`, { replace: true });
      },
    }),
    [key, navigate],
  );

  return (
    <NetworkContext.Provider value={context}>
      <div className="shell">
        <header className="topbar">
          <div className="topbar-inner">
            <Link to="/" className="wordmark" aria-label="Sureword home">
              <Seal size={28} />
              Sureword
            </Link>
            <nav className="nav" aria-label="Main">
              <NavLink to="/" end>
                Desk
              </NavLink>
              <NavLink to="/new">New commitment</NavLink>
              <NavLink to="/reserve">Reserve</NavLink>
              <NavLink to="/record">Records</NavLink>
            </nav>
            <div className="topbar-end">
              <NetworkSwitch />
              <WalletButton />
            </div>
          </div>
        </header>
        <main className="page">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/new" element={<NewCommitment />} />
            <Route path="/review" element={<Review />} />
            <Route path="/c/:id" element={<CommitmentPage />} />
            <Route path="/reserve" element={<ReservePage />} />
            <Route path="/record" element={<RecordPage />} />
            <Route path="/record/:address" element={<RecordPage />} />
            <Route path="*" element={<p className="empty">Nothing here. <Link to="/">Back to the desk</Link>.</p>} />
          </Routes>
        </main>
        <footer className="footer">
          <div className="footer-inner">
            <span>Sureword is a reference application on QIE. No owner, no fees, no oracle.</span>
            <span>
              USDC from Base arrives through <a href={LANDFALL_ORIGIN}>Landfall</a>'s public widget.
            </span>
            <span>Unaudited: holdings are capped at deployment.</span>
          </div>
        </footer>
      </div>
    </NetworkContext.Provider>
  );
}
