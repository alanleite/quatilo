// The browser entry: the page on Studio's API through the server's /api/, or
// through the relay on a standalone page (specs/008-studio-web/contracts/web.md).
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/elements.css";
import "./styles/components.css";
import "./styles/layout.css";
import "./styles/review.css";
import "./styles/app.css";
import "./styles/cycle.css";
import { createRoot } from "react-dom/client";
import { createHttpStudioApi } from "../http-studio-api.ts";
import { App } from "./App.tsx";
import navigation from "./navigation.json" with { type: "text" };
import { createRelay, type RelayControl } from "./relay.ts";

type Page = Window & {
  __QUATILO_RELAY__?: boolean;
  quatiloRelay?: RelayControl;
  __QUATILO_NAVIGATION__?: string;
};

const page = window as Page;
const relay = page.__QUATILO_RELAY__ === true ? createRelay() : null;
if (relay) page.quatiloRelay = relay.control;
const api = createHttpStudioApi("/api", relay?.fetch);
const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <App
      api={api}
      storage={window.localStorage}
      navigation={
        page.__QUATILO_NAVIGATION__ ?? (navigation as unknown as string)
      }
    />,
  );
