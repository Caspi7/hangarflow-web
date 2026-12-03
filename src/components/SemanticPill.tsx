import React from "react";

export type PillTone =
  | "success"
  | "warning"
  | "danger"
  | "drive"
  | "accent"
  | "teal"
  | "imported"
  | "neutral";

interface SemanticPillProps {
  tone?: PillTone;
  dot?: boolean;
  children: React.ReactNode;
  title?: string;
}

export const SemanticPill: React.FC<SemanticPillProps> = ({
  tone = "neutral",
  dot = false,
  children,
  title,
}) => (
  <span
    className={`semantic-pill pill-${tone}${dot ? " has-dot" : ""}`}
    title={title}
  >
    {dot && <span className="pill-dot" aria-hidden="true" />}
    <span>{children}</span>
  </span>
);

interface ChipPillProps {
  label: string;
  onRemove: () => void;
}

export const ChipPill: React.FC<ChipPillProps> = ({ label, onRemove }) => (
  <button
    type="button"
    className="chip-pill"
    onClick={onRemove}
    title={`Filter "${label}" verwijderen`}
  >
    <span>{label}</span>
    <span aria-hidden="true">×</span>
  </button>
);
