import { useEffect, useId, useRef } from "react";
import { TriangleAlert } from "lucide-react";

import SESButton from "../actions/SESButton";

export default function SESConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  variant = "default",
  confirmVariant = "primary",
  loading = false,
  dismissible = true,
  onConfirm,
  onCancel,
}) {
  const isDanger = variant === "danger";
  const titleId = useId();
  const messageId = useId();
  const cancelButtonRef = useRef(null);
  const confirmButtonRef = useRef(null);
  const previousFocusRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    previousFocusRef.current = document.activeElement;
    const initialFocus = dismissible ? cancelButtonRef.current : confirmButtonRef.current;
    initialFocus?.focus();

    const handleKeyDown = (event) => {
      if (event.key === "Escape" && dismissible && !loading) onCancel();
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [dismissible, loading, onCancel, open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-950/45 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          {isDanger && (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
              <TriangleAlert aria-hidden="true" size={20} />
            </span>
          )}
          <h2
            id={titleId}
            className={`text-xl font-semibold ${isDanger ? "text-red-700" : "text-slate-900"}`}
          >
            {title}
          </h2>
        </div>
        <p
          id={messageId}
          className={`mt-3 text-sm leading-6 ${
            isDanger
              ? "rounded-xl border border-red-100 bg-red-50/60 p-4 text-slate-700"
              : "text-slate-600"
          }`}
        >
          {message}
        </p>

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {dismissible && (
            <SESButton
              ref={cancelButtonRef}
              variant="secondary"
              onClick={onCancel}
              disabled={loading}
            >
              {cancelLabel}
            </SESButton>
          )}
          <SESButton
            ref={confirmButtonRef}
            variant={confirmVariant}
            onClick={onConfirm}
            disabled={loading}
          >
            {confirmLabel}
          </SESButton>
        </div>
      </div>
    </div>
  );
}
