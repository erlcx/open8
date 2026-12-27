import type { Config } from "tailwindcss";

declare const preset: Omit<Config, "content"> & { content: Config["content"] };
export default preset;
