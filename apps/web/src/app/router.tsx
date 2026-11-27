import { createBrowserRouter } from "react-router";

import { HomePage } from "../features/home/HomePage";
import { NotFound } from "./NotFound";
import { Shell } from "./Shell";

// Pages that bring the SDK, the markdown renderer or recorded evidence load on demand, keeping the home page light.
export const router = createBrowserRouter([
  { path: "/embed", lazy: () => import("../features/embed/EmbedPage").then((m) => ({ Component: m.EmbedPage })) },
  {
    element: <Shell />,
    children: [
      { index: true, element: <HomePage /> },
      { path: "app", lazy: () => import("../features/send/SendPage").then((m) => ({ Component: m.SendPage })) },
      { path: "app/:id", lazy: () => import("../features/send/IntentPage").then((m) => ({ Component: m.IntentPage })) },
      { path: "activity", lazy: () => import("../features/activity/ActivityPage").then((m) => ({ Component: m.ActivityPage })) },
      { path: "recover", lazy: () => import("../features/recover/RecoverPage").then((m) => ({ Component: m.RecoverPage })) },
      { path: "evidence", lazy: () => import("../features/evidence/EvidencePage").then((m) => ({ Component: m.EvidencePage })) },
      { path: "judges", lazy: () => import("../features/judges/JudgesPage").then((m) => ({ Component: m.JudgesPage })) },
      { path: "docs", lazy: () => import("../features/docs/DocsPage").then((m) => ({ Component: m.DocsPage })) },
      { path: "docs/:slug", lazy: () => import("../features/docs/DocsPage").then((m) => ({ Component: m.DocsPage })) },
      { path: "*", element: <NotFound /> },
    ],
  },
]);
