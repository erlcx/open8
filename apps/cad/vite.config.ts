import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { baseRedirect } from "../../scripts/vite-base-redirect";
import { serviceProxy } from "../../scripts/vite-services";

export default defineConfig({
  base: "/cad/",
  plugins: [react(), baseRedirect("/cad/")],
  // Listen on all interfaces so other devices on the LAN can reach the dev server.
  server: { host: true, proxy: serviceProxy }
});
