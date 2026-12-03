import React, { createContext, useCallback, useContext, useState } from 'react';

export type ToastVariant = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  detail?: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  showToast: (message: string, variant?: ToastVariant, detail?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, variant: ToastVariant = 'success', detail?: string) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev.slice(-4), { id, message, detail, variant }]);
      setTimeout(() => dismiss(id), 4200);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"
      >
        {toasts.map((t) => {
          const borderClass =
            t.variant === 'success'
              ? 'border-[#1B4332] dark:border-emerald-700'
              : t.variant === 'error'
                ? 'border-[#991B1B] dark:border-red-700'
                : 'border-[#8C8575] dark:border-stone-600';

          const tagClass =
            t.variant === 'success'
              ? 'text-[#1B4332] dark:text-emerald-400'
              : t.variant === 'error'
                ? 'text-[#991B1B] dark:text-red-400'
                : 'text-[#4D5851] dark:text-stone-300';

          const tagLabel =
            t.variant === 'success' ? 'SAVED' : t.variant === 'error' ? 'ERROR' : 'NOTICE';

          return (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-start justify-between gap-3 rounded-[3px] border bg-[#FCFBF7] dark:bg-[#1B201D] px-3.5 py-2.5 ${borderClass}`}
            >
              <div className="min-w-0">
                <p className={`font-mono text-[10px] font-semibold tracking-wider ${tagClass}`}>
                  {tagLabel}
                </p>
                <p className="text-sm font-semibold text-[#1A231E] dark:text-[#EAE7DF] leading-snug">
                  {t.message}
                </p>
                {t.detail && (
                  <p className="mt-0.5 text-xs text-[#5B645E] dark:text-stone-400">
                    {t.detail}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="text-sm font-mono text-[#6B746E] hover:text-[#1A231E] dark:hover:text-white px-1 cursor-pointer"
                aria-label="Dismiss notification"
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
