/** The part of Vite's `import.meta.env` this package reads. The apps have the full types. */
interface ImportMetaEnv {
  readonly DEV: boolean;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
