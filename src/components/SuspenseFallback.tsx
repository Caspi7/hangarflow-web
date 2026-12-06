import React from "react";
import { AppLogo } from "./FluentIcon.tsx";

interface ViewFallbackProps {
  label?: string;
}

/** Theme-aware Suspense fallback displayed while a lazy domain view chunk loads. */
export const ViewFallback: React.FC<ViewFallbackProps> = ({
  label = "Weergave laden...",
}) => {
  return (
    <div className="split-view-col">
      <div className="section-card lazy-fallback-card" role="status" aria-live="polite">
        <AppLogo size={32} />
        <div className="lazy-fallback-title">{label}</div>
        <div className="meter-track" aria-hidden="true">
          <div className="meter-fill is-indeterminate" />
        </div>
      </div>
    </div>
  );
};

/** Theme-aware Suspense fallback displayed while a lazy modal chunk loads. */
export const ModalFallback: React.FC = () => {
  return (
    <div className="modal-backdrop" role="status" aria-live="polite">
      <div className="modal-frame size-compact lazy-fallback-modal">
        <div className="lazy-fallback-title">Venster laden...</div>
        <div className="meter-track" aria-hidden="true">
          <div className="meter-fill is-indeterminate" />
        </div>
      </div>
    </div>
  );
};
