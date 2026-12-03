import { useRef, type KeyboardEvent, type ReactNode } from "react";

export interface TabOption<T extends string> {
  id: T;
  label: ReactNode;
  icon?: ReactNode;
  count?: number;
}

interface TabBarProps<T extends string> {
  ariaLabel: string;
  items: ReadonlyArray<TabOption<T>>;
  value: T;
  onChange: (next: T) => void;
  compactMargin?: boolean;
  className?: string;
}

/**
 * Accessible horizontal segmented tablist:
 * - Uses `aria-selected` without `aria-controls`, keeping tabs on a single scrollable row.
 * - Supports ArrowLeft/ArrowRight/Home/End selection-follows-focus and scrolls active tab into view.
 */
export function TabBar<T extends string>({
  ariaLabel,
  items,
  value,
  onChange,
  compactMargin = false,
  className = "",
}: TabBarProps<T>) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const selectIndex = (index: number) => {
    const target = items[index];
    if (!target) return;
    onChange(target.id);
    const el = buttonRefs.current[index];
    if (el) {
      el.focus();
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const current = items.findIndex((item) => item.id === value);
    if (current < 0 || items.length === 0) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      selectIndex((current + 1) % items.length);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      selectIndex((current - 1 + items.length) % items.length);
    } else if (e.key === "Home") {
      e.preventDefault();
      selectIndex(0);
    } else if (e.key === "End") {
      e.preventDefault();
      selectIndex(items.length - 1);
    }
  };

  return (
    <div
      className={`seg-tabs ${className}`.trim()}
      role="tablist"
      aria-label={ariaLabel}
      style={compactMargin ? { marginBlockEnd: 0 } : undefined}
      onKeyDown={handleKeyDown}
    >
      {items.map((item, idx) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            ref={(el) => {
              buttonRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            className="seg-tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={(e) => {
              onChange(item.id);
              e.currentTarget.scrollIntoView({
                block: "nearest",
                inline: "nearest",
              });
            }}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span className="seg-count">{item.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
