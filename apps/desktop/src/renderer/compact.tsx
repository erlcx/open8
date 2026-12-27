import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { CompactRadio } from "./CompactRadio";
import "./styles.css";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <CompactRadio />
  </StrictMode>
);
