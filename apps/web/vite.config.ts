import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { serviceProxy } from "../../scripts/vite-services";

export default defineConfig({
  plugins: [react()],
  server: { host: true, proxy: serviceProxy }
});
