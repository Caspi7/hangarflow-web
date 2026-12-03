import React from "react";

export interface DataGridColumn<T> {
  key: string;
  label: string;
  width?: string;
  align?: "left" | "right";
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T, index: number) => React.ReactNode;
}

interface DataGridProps<T> {
  rows: readonly T[];
  columns: readonly DataGridColumn<T>[];
  rowKey: (row: T, index: number) => string;
  selectedKey?: string | null;
  onSelect?: (row: T, index: number) => void;
  onDoubleClick?: (row: T, index: number) => void;
  sortKey?: string;
  sortAsc?: boolean;
  onSortChange?: (key: string) => void;
  emptyText?: string;
}

export function DataGrid<T>({
  rows,
  columns,
  rowKey,
  selectedKey,
  onSelect,
  onDoubleClick,
  sortKey,
  sortAsc = true,
  onSortChange,
  emptyText = "Geen regels om weer te geven.",
}: DataGridProps<T>) {
  return (
    <div className="data-grid-wrap">
      <table className="data-grid">
        <thead>
          <tr>
            {columns.map((col) => {
              const isSorted = sortKey === col.key;
              const indicator = isSorted ? (sortAsc ? " ▲" : " ▼") : "";
              return (
                <th
                  key={col.key}
                  style={col.width ? { width: col.width } : undefined}
                  className={`${col.align === "right" ? "align-right" : ""}${
                    col.sortable ? " is-sortable" : ""
                  }`}
                  onClick={() => {
                    if (col.sortable && onSortChange) {
                      onSortChange(col.key);
                    }
                  }}
                >
                  {col.label}
                  {indicator}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={columns.length}
                style={{
                  textAlign: "center",
                  color: "var(--muted)",
                  padding: "16px 8px",
                  cursor: "default",
                }}
              >
                {emptyText}
              </td>
            </tr>
          ) : (
            rows.map((row, idx) => {
              const key = rowKey(row, idx);
              const isSelected = selectedKey != null && selectedKey === key;
              return (
                <tr
                  key={key}
                  className={isSelected ? "is-selected" : undefined}
                  onClick={() => onSelect?.(row, idx)}
                  onDoubleClick={() => onDoubleClick?.(row, idx)}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={col.align === "right" ? "align-right" : undefined}
                    >
                      {col.render(row, idx)}
                    </td>
                  ))}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
