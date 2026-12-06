import React, { useEffect, useState } from "react";

export interface DataGridColumn<T> {
  key: string;
  label: string;
  width?: string;
  align?: "left" | "right";
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T, index: number) => React.ReactNode;
}

export interface DataGridPagination {
  pageSizeOptions?: readonly number[];
  defaultPageSize?: number;
  itemLabel?: string;
  resetKey?: string | number;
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
  pagination?: DataGridPagination;
}

const DEFAULT_PAGE_SIZES = [50, 100, 250, 500] as const;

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
  pagination,
}: DataGridProps<T>) {
  const pageSizeOptions = pagination?.pageSizeOptions ?? DEFAULT_PAGE_SIZES;
  const [pageSize, setPageSize] = useState<number>(
    pagination?.defaultPageSize ?? pageSizeOptions[0] ?? 100,
  );
  const [page, setPage] = useState<number>(1);

  useEffect(() => {
    setPage(1);
  }, [pagination?.resetKey, sortKey, sortAsc]);

  const totalPages = pagination ? Math.max(1, Math.ceil(rows.length / pageSize)) : 1;
  const safePage = pagination ? Math.min(page, totalPages) : 1;
  const startIdx = pagination ? (safePage - 1) * pageSize : 0;
  const endIdx = pagination ? Math.min(rows.length, startIdx + pageSize) : rows.length;
  const visibleRows = pagination ? rows.slice(startIdx, endIdx) : rows;

  const table = (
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
          {visibleRows.length === 0 ? (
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
            visibleRows.map((row, localIdx) => {
              const idx = startIdx + localIdx;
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

  if (!pagination) {
    return table;
  }

  return (
    <div className="data-grid-paginated">
      {table}
      {rows.length > 0 && (
        <div className="data-grid-pager">
          <span className="muted-text" style={{ fontSize: 12 }}>
            {startIdx + 1}–{endIdx} van {rows.length} {pagination.itemLabel ?? "regels"}
          </span>
          <div className="row-gap-6">
            <label className="muted-text" style={{ fontSize: 12 }}>
              Per pagina:
            </label>
            <select
              className="select select-sm"
              aria-label="Aantal per pagina"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-sm"
              disabled={safePage <= 1}
              onClick={() => setPage(1)}
              title="Eerste pagina"
              aria-label="Eerste pagina"
            >
              «
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, Math.min(p, totalPages) - 1))}
              title="Vorige pagina"
              aria-label="Vorige pagina"
            >
              Vorige
            </button>
            <span className="mono" style={{ fontSize: 12 }}>
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              title="Volgende pagina"
              aria-label="Volgende pagina"
            >
              Volgende
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={safePage >= totalPages}
              onClick={() => setPage(totalPages)}
              title="Laatste pagina"
              aria-label="Laatste pagina"
            >
              »
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
