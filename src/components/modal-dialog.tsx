"use client";

import type { ReactNode } from "react";
import { X } from "lucide-react";

type ModalDialogProps = {
  open: boolean;
  titleId: string;
  title: string;
  badge?: ReactNode;
  closeLabel: string;
  scrollable?: boolean;
  onClose: () => void;
  children: ReactNode;
};

export function ModalDialog({
  open,
  titleId,
  title,
  badge,
  closeLabel,
  scrollable = false,
  onClose,
  children,
}: ModalDialogProps) {
  if (!open) return null;

  return (
    <div className="cs-modal-overlay" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <button
        type="button"
        className="cs-modal-backdrop"
        aria-label={closeLabel}
        tabIndex={-1}
        onClick={onClose}
      />
      <div className={`cs-glass-modal ${scrollable ? "cs-glass-modal-scroll" : ""}`}>
        <div className="cs-modal-head">
          <div className="cs-modal-title-group">
            <h2 id={titleId}>{title}</h2>
            {badge}
          </div>
          <button
            type="button"
            className="cs-glass-dismiss"
            aria-label={closeLabel}
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
