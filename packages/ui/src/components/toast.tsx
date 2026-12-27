import * as React from "react";
import { CheckCircle2, Info, TriangleAlert, X, XCircle } from "lucide-react";

import { cn } from "../lib/utils";

export type ToastVariant = "default" | "success" | "warning" | "destructive" | "info";

export interface ToastOptions {
  title: string;
  description?: string;
  variant?: ToastVariant;
  /** Auto-dismiss delay in ms. Defaults to 5000; pass 0 to keep it open. */
  duration?: number;
  /** One thing to do about it, like undoing it. Doing it closes the toast. */
  action?: { label: string; onClick: () => void };
}

interface ToastRecord extends ToastOptions {
  id: string;
}

interface ToastContextValue {
  toast: (options: ToastOptions) => string;
  dismiss: (id: string) => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = React.useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within <ToastProvider>");
  return ctx;
}

const variantConfig: Record<ToastVariant, { icon: React.ComponentType<{ className?: string }>; accent: string }> = {
  default: { icon: Info, accent: "text-foreground" },
  success: { icon: CheckCircle2, accent: "text-success" },
  warning: { icon: TriangleAlert, accent: "text-warning" },
  destructive: { icon: XCircle, accent: "text-destructive" },
  info: { icon: Info, accent: "text-info" },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastRecord[]>([]);
  const timers = React.useRef<Map<string, ReturnType<typeof setTimeout>>>(null);

  if (timers.current === null) {
    timers.current = new Map();
  }

  const dismiss = React.useCallback((id: string) => {
    setToasts((current) => current.filter((t) => t.id !== id));
    const timer = timers.current?.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current?.delete(id);
    }
  }, []);

  const toast = React.useCallback(
    (options: ToastOptions) => {
      const id = Math.random().toString(36).slice(2);
      const duration = options.duration ?? 5000;
      setToasts((current) => [...current, { ...options, id }]);
      if (duration > 0) {
        timers.current?.set(
          id,
          setTimeout(() => dismiss(id), duration),
        );
      }
      return id;
    },
    [dismiss],
  );

  React.useEffect(() => {
    const map = timers.current;
    return () => map?.forEach((timer) => clearTimeout(timer));
  }, []);

  const value = React.useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* Above a bar of buttons at the bottom when there is one, so a message never covers them. */}
      <div className="pointer-events-none fixed bottom-0 right-0 z-[100] flex w-full max-w-sm flex-col gap-2 p-4 [body:has([data-bottom-bar])_&]:bottom-28">
        {toasts.map((t) => {
          const { icon: Icon, accent } = variantConfig[t.variant ?? "default"];
          return (
            <output
              key={t.id}
              aria-live="polite"
              className={cn(
                "pointer-events-auto flex items-start gap-3 rounded-lg border border-border bg-popover p-4 text-popover-foreground shadow-lg",
                "animate-in slide-in-from-right-full fade-in-0",
              )}
            >
              <Icon className={cn("mt-0.5 size-5 shrink-0", accent)} />
              <div className="flex-1 space-y-0.5">
                <p className="text-sm font-semibold leading-tight">{t.title}</p>
                {t.description ? <p className="text-sm text-muted-foreground">{t.description}</p> : null}
              </div>
              {t.action ? (
                <button
                  type="button"
                  onClick={() => {
                    dismiss(t.id);
                    t.action?.onClick();
                  }}
                  className="-my-0.5 shrink-0 rounded-sm text-sm font-semibold underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t.action.label}
                </button>
              ) : null}
              <button
                type="button"
                aria-label="Dismiss"
                onClick={() => dismiss(t.id)}
                className="shrink-0 text-muted-foreground opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" />
              </button>
            </output>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
