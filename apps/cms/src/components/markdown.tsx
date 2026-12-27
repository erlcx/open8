import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@open8/ui";

/**
 * Render a document body written in (GitHub-flavored) markdown. Each element is
 * mapped to the design-token Tailwind classes since the app has no typography
 * plugin. Links open in a new tab; raw HTML is not rendered (react-markdown
 * escapes it by default), so user content can't inject markup.
 */
const components: Components = {
  // The page already has its title, so headings in the text start one level below it.
  h1: ({ children }) => (
    <h2 className="mb-3 mt-8 text-xl font-bold leading-7 first:mt-0">{children}</h2>
  ),
  h2: ({ children }) => (
    <h3 className="mb-2 mt-8 text-lg font-bold leading-6 first:mt-0">{children}</h3>
  ),
  h3: ({ children }) => <h4 className="mb-2 mt-6 font-semibold first:mt-0">{children}</h4>,
  h4: ({ children }) => <h5 className="mb-2 mt-6 font-semibold first:mt-0">{children}</h5>,
  p: ({ children }) => <p className="my-4 first:mt-0 last:mb-0">{children}</p>,
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="text-info underline underline-offset-2 hover:no-underline"
    >
      {children}
    </a>
  ),
  ul: ({ children }) => <ul className="my-4 ml-6 list-disc space-y-1">{children}</ul>,
  ol: ({ children }) => <ol className="my-4 ml-6 list-decimal space-y-1">{children}</ol>,
  blockquote: ({ children }) => (
    <blockquote className="my-4 border-l-2 border-input pl-4 text-muted-foreground">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-6 border-border" />,
  code: ({ children }) => (
    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em]">{children}</code>
  ),
  pre: ({ children }) => (
    <pre className="my-4 overflow-x-auto rounded bg-muted p-4 text-sm [&>code]:bg-transparent [&>code]:p-0">
      {children}
    </pre>
  ),
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="border-b border-border">{children}</thead>,
  th: ({ children }) => <th className="px-3 py-2 text-left font-semibold text-foreground">{children}</th>,
  td: ({ children }) => <td className="border-t border-border px-3 py-2">{children}</td>,
  // Without a mapping here an image rendered at its natural size and blew the
  // column apart. Loading lazily matters because an announcement can carry
  // several and they are all below the fold.
  img: ({ src, alt }) => (
    <img
      src={typeof src === "string" ? src : undefined}
      alt={alt ?? ""}
      loading="lazy"
      className="my-4 max-h-[32rem] w-auto max-w-full rounded object-contain"
    />
  )
};

export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn("break-words text-base leading-[26px]", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  );
}

/** A text without its opening heading, when that only says the page's title again. */
export function withoutTitle(body: string, title: string) {
  const [, heading, rest] = /^\s*#{1,3}[ \t]+(.+?)[ \t#]*(?:\r?\n|$)([\s\S]*)$/.exec(body) ?? [];
  if (!heading) return body;
  // "Pursuit Policy (Draft)" and "Pursuit Policy" are the same title.
  const [a, b] = [heading, title].map((text) => text.replace(/\(.*\)/, "").trim().toLowerCase());
  return a === b ? rest : body;
}
