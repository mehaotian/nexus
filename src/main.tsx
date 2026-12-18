import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { advanceBoot, dismissBoot } from "./boot";
import "lenis/dist/lenis.css";
import "./styles/global.css";

advanceBoot(46, "同步界面");
window.setTimeout(() => dismissBoot(), 14000);

const root = document.querySelector("#root");
if (!root) throw new Error("找不到根节点");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
