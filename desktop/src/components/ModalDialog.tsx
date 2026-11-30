import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: "sm" | "md" | "lg" | "xl";
  closedby?: "any" | "closerequest" | "none";
  footer?: ReactNode;
  children: ReactNode;
}

export function ModalDialog({
  open,
  onClose,
  title,
  subtitle,
  size = "md",
  closedby = "any",
  footer,
  children,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };
    const handleCancel = (e: Event) => {
      if (closedby === "none") {
        e.preventDefault();
      }
    };

    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("cancel", handleCancel);

    // Fallback for browsers without native <dialog closedby="any"> support:
    // Require both pointerdown and pointerup outside the dialog rect so drag-selection doesn't dismiss.
    const needsFallback =
      closedby === "any" && !("closedBy" in HTMLDialogElement.prototype);
    let pressedOutside = false;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && dialog.open) {
        dialog.close();
      }
      pressedOutside = false;
    };

    if (needsFallback) {
      dialog.addEventListener("pointerdown", onPointerDown);
      dialog.addEventListener("pointerup", onPointerUp);
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("cancel", handleCancel);
      if (needsFallback) {
        dialog.removeEventListener("pointerdown", onPointerDown);
        dialog.removeEventListener("pointerup", onPointerUp);
      }
    };
  }, [closedby, onClose]);

  return (
    <dialog
      ref={dialogRef}
      className={`modal-dialog modal-${size}`}
      aria-labelledby={titleId}
      {...({ closedby } as Record<string, string>)}
    >
      <div className="modal-header">
        <div className="modal-heading">
          <h1 id={titleId} className="modal-title">
            {title}
          </h1>
          {subtitle && <p className="modal-subtitle">{subtitle}</p>}
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="关闭弹窗"
          onClick={() => dialogRef.current?.close()}
        >
          <X size={18} />
        </button>
      </div>
      <div className="modal-body scroller">{children}</div>
      {footer && <div className="modal-footer">{footer}</div>}
    </dialog>
  );
}
