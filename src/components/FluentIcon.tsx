import React from "react";

export type IconName =
  | "theme"
  | "help"
  | "update"
  | "notes"
  | "more"
  | "refresh"
  | "close"
  | "search"
  | "settings"
  | "check"
  | "folder"
  | "drive"
  | "board"
  | "list"
  | "warning"
  | "shield"
  | "sparkle"
  | "model"
  | "upload"
  | "download"
  | "undo"
  | "lock"
  | "arrow-left"
  | "arrow-right"
  | "plane";

export type IconTint =
  | "current"
  | "drive"
  | "teal"
  | "warning"
  | "imported"
  | "accent"
  | "success"
  | "danger"
  | "folder"
  | "muted";

const TINT_VAR: Record<IconTint, string> = {
  current: "currentColor",
  drive: "var(--drive)",
  teal: "var(--teal)",
  warning: "var(--warning)",
  imported: "var(--imported)",
  accent: "var(--accent)",
  success: "var(--success)",
  danger: "var(--danger)",
  folder: "var(--folder)",
  muted: "var(--muted)",
};

interface FluentIconProps {
  name: IconName;
  size?: number;
  tint?: IconTint;
  className?: string;
}

export const FluentIcon: React.FC<FluentIconProps> = ({
  name,
  size = 14,
  tint = "current",
  className,
}) => {
  const color = TINT_VAR[tint];

  if (name === "folder") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M2 4.2 A1.2 1.2 0 0 1 3.2 3 H6.3 L7.6 4.5 H12.8 A1.2 1.2 0 0 1 14 5.7 V11.8 A1.2 1.2 0 0 1 12.8 13 H3.2 A1.2 1.2 0 0 1 2 11.8 Z"
          fill="var(--folder)"
          stroke="var(--folder-stroke)"
          strokeWidth="1"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke={color}
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {name === "theme" && (
        <path d="M10.8 2.6 A5.6 5.6 0 1 0 13.4 10.6 A4.6 4.6 0 0 1 10.8 2.6 Z" />
      )}
      {name === "help" && (
        <>
          <circle cx="8" cy="8" r="6.2" />
          <path d="M6.3 6.2 A1.8 1.8 0 0 1 9.8 6.5 C9.8 7.8 8 8.1 8 9.4" />
          <circle cx="8" cy="11.6" r="0.6" fill={color} stroke="none" />
        </>
      )}
      {name === "update" && (
        <path d="M8 2.5 V10 M5 7.5 L8 10.5 L11 7.5 M3 13 H13" />
      )}
      {name === "notes" && (
        <>
          <rect x="3" y="2" width="10" height="12" rx="1.5" />
          <line x1="5.2" y1="5.5" x2="10.8" y2="5.5" />
          <line x1="5.2" y1="8.2" x2="10.8" y2="8.2" />
          <line x1="5.2" y1="10.9" x2="9" y2="10.9" />
        </>
      )}
      {name === "more" && (
        <>
          <circle cx="3.5" cy="8" r="1.1" fill={color} stroke="none" />
          <circle cx="8" cy="8" r="1.1" fill={color} stroke="none" />
          <circle cx="12.5" cy="8" r="1.1" fill={color} stroke="none" />
        </>
      )}
      {name === "refresh" && (
        <>
          <path d="M13 8 A5 5 0 1 1 11.5 4.5" />
          <path d="M10.5 2.5 L12.2 4.7 L9.6 5.2" />
        </>
      )}
      {name === "close" && <path d="M4 4 L12 12 M12 4 L4 12" />}
      {name === "search" && (
        <>
          <circle cx="7" cy="7" r="4.2" />
          <path d="M10.2 10.2 L13.5 13.5" />
        </>
      )}
      {name === "settings" && (
        <>
          <line x1="2.5" y1="4.5" x2="13.5" y2="4.5" />
          <circle cx="5.5" cy="4.5" r="1.4" fill="var(--surface)" />
          <line x1="2.5" y1="8" x2="13.5" y2="8" />
          <circle cx="10.5" cy="8" r="1.4" fill="var(--surface)" />
          <line x1="2.5" y1="11.5" x2="13.5" y2="11.5" />
          <circle cx="6.5" cy="11.5" r="1.4" fill="var(--surface)" />
        </>
      )}
      {name === "check" && <path d="M3.5 8.5 L6.5 11.5 L12.5 4.5" />}
      {name === "drive" && (
        <>
          <rect x="2.2" y="3.5" width="11.6" height="9" rx="1.5" />
          <line x1="2.2" y1="9" x2="13.8" y2="9" />
          <circle cx="11.4" cy="10.8" r="0.7" fill={color} stroke="none" />
        </>
      )}
      {name === "board" && (
        <>
          <rect x="2.2" y="2.5" width="11.6" height="11" rx="1.4" />
          <line x1="6.1" y1="2.5" x2="6.1" y2="13.5" />
          <line x1="10" y1="2.5" x2="10" y2="13.5" />
          <line x1="2.2" y1="6.8" x2="13.8" y2="6.8" />
        </>
      )}
      {name === "list" && (
        <>
          <line x1="5" y1="4.2" x2="13.5" y2="4.2" />
          <line x1="5" y1="8" x2="13.5" y2="8" />
          <line x1="5" y1="11.8" x2="13.5" y2="11.8" />
          <circle cx="2.6" cy="4.2" r="0.7" fill={color} stroke="none" />
          <circle cx="2.6" cy="8" r="0.7" fill={color} stroke="none" />
          <circle cx="2.6" cy="11.8" r="0.7" fill={color} stroke="none" />
        </>
      )}
      {name === "warning" && (
        <>
          <path d="M8 2.4 L14 13 H2 Z" />
          <line x1="8" y1="6.4" x2="8" y2="9.4" />
          <circle cx="8" cy="11.2" r="0.6" fill={color} stroke="none" />
        </>
      )}
      {name === "shield" && (
        <>
          <path d="M8 2.2 L13 4.2 V7.8 C13 10.9 10.9 13 8 14 C5.1 13 3 10.9 3 7.8 V4.2 Z" />
          <path d="M5.7 8 L7.3 9.6 L10.5 6.4" />
        </>
      )}
      {name === "sparkle" && (
        <>
          <path d="M8 2 L9.3 5.9 L13.2 7.2 L9.3 8.5 L8 12.4 L6.7 8.5 L2.8 7.2 L6.7 5.9 Z" />
          <path d="M12.6 10.6 L13.1 12 L14.5 12.5 L13.1 13 L12.6 14.4 L12.1 13 L10.7 12.5 L12.1 12 Z" />
        </>
      )}
      {name === "model" && (
        <>
          <circle cx="3.5" cy="4.5" r="1.4" />
          <circle cx="3.5" cy="11.5" r="1.4" />
          <circle cx="12.5" cy="8" r="1.6" />
          <path d="M4.9 5 L11 7.6 M4.9 11 L11 8.4" />
        </>
      )}
      {name === "upload" && (
        <path d="M8 10.8 V3.2 M5 6 L8 3 L11 6 M3 13 H13" />
      )}
      {name === "download" && (
        <path d="M8 2.8 V10.4 M5 7.6 L8 10.6 L11 7.6 M3 13 H13" />
      )}
      {name === "undo" && (
        <>
          <path d="M4.2 5.5 H9.8 A3.5 3.5 0 0 1 9.8 12.5 H6.5" />
          <path d="M6.2 3.3 L3.8 5.5 L6.2 7.7" />
        </>
      )}
      {name === "lock" && (
        <>
          <rect x="3.2" y="7.2" width="9.6" height="6.4" rx="1.4" />
          <path d="M5.3 7.2 V5.2 A2.7 2.7 0 0 1 10.7 5.2 V7.2" />
        </>
      )}
      {name === "arrow-left" && <path d="M10 3.5 L5.5 8 L10 12.5" />}
      {name === "arrow-right" && <path d="M6 3.5 L10.5 8 L6 12.5" />}
      {name === "plane" && (
        <>
          <path d="M8 2 V14" />
          <path d="M2.8 9.8 L8 6.4 L13.2 9.8" />
          <path d="M5.6 13.2 L8 11.8 L10.4 13.2" />
        </>
      )}
    </svg>
  );
};

export const AppLogo: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 256 256"
    aria-hidden="true"
    style={{ flexShrink: 0 }}
  >
    <defs>
      <linearGradient id="hf-logo-grad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#0078d4" />
        <stop offset="100%" stopColor="#0067c0" />
      </linearGradient>
    </defs>
    <rect x="12" y="12" width="232" height="232" rx="53" fill="url(#hf-logo-grad)" />
    <g fill="none" stroke="#ffffff" strokeLinecap="round" strokeLinejoin="round">
      <line x1="62" y1="78" x2="102" y2="78" strokeWidth="14" opacity="0.55" />
      <line x1="62" y1="178" x2="102" y2="178" strokeWidth="14" opacity="0.55" />
      <line x1="154" y1="78" x2="194" y2="78" strokeWidth="14" opacity="0.55" />
      <line x1="154" y1="178" x2="194" y2="178" strokeWidth="14" opacity="0.55" />
      <line x1="128" y1="56" x2="128" y2="198" strokeWidth="18" />
      <path d="M62 142 L128 96 L194 142" strokeWidth="18" />
      <path d="M98 188 L128 170 L158 188" strokeWidth="16" />
    </g>
  </svg>
);
