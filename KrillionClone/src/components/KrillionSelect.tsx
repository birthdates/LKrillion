"use client";

import { useEffect, useId, useRef, useState } from "react";

export interface KrillionSelectOption<T extends string = string> {
  value: T;
  label: string;
  badge?: string;
}

interface KrillionSelectProps<T extends string = string> {
  value: T;
  options: readonly KrillionSelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
}

export default function KrillionSelect<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  disabled = false,
  className = "",
}: KrillionSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(() =>
    Math.max(
      0,
      options.findIndex((o) => o.value === value)
    )
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const selectedOption =
    options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % options.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlightedIndex(
          (prev) => (prev - 1 + options.length) % options.length
        );
        return;
      }
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const chosen = options[highlightedIndex];
        if (chosen) {
          onChange(chosen.value);
          setOpen(false);
        }
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, options, highlightedIndex, onChange]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-index="${highlightedIndex}"]`
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [open, highlightedIndex]);

  const handleToggle = () => {
    if (disabled) return;
    if (!open) {
      const idx = options.findIndex((o) => o.value === value);
      setHighlightedIndex(idx >= 0 ? idx : 0);
    }
    setOpen((prev) => !prev);
  };

  return (
    <div ref={containerRef} className={`relative shrink-0 ${className}`}>
      <button
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listboxId}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={handleToggle}
        className={`group flex items-center justify-between gap-2.5 min-w-[156px] max-w-[195px] px-3 py-1.5 bg-abyss border text-left transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          open
            ? "border-lumen-cyan text-lumen-cyan shadow-[0_0_16px_rgba(77,227,255,0.28)]"
            : "border-line-light text-foam hover:border-lumen-cyan hover:shadow-[0_0_12px_rgba(77,227,255,0.16)]"
        }`}
      >
        <span className="truncate text-base tracking-wide">
          {selectedOption?.label}
        </span>
        <span
          className={`text-xs transition-transform duration-200 shrink-0 ${
            open
              ? "rotate-180 text-lumen-cyan"
              : "text-drift group-hover:text-lumen-cyan"
          }`}
        >
          ▾
        </span>
      </button>

      {open && (
        <div
          id={listboxId}
          ref={listRef}
          role="listbox"
          aria-label={ariaLabel}
          className="absolute end-0 mt-1.5 w-56 max-h-64 overflow-y-auto no-scrollbar z-50 bg-[#060f1d]/95 backdrop-blur-md border border-lumen-cyan/70 border-t-2 border-t-lumen-cyan shadow-[0_14px_38px_rgba(0,0,0,0.92),0_0_22px_rgba(77,227,255,0.18)] divide-y divide-line/40 animate-fade-in"
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === highlightedIndex;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                data-index={idx}
                aria-selected={isSelected}
                onMouseEnter={() => setHighlightedIndex(idx)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-start text-base cursor-pointer transition-colors border-s-2 ${
                  isSelected
                    ? "bg-[#0b2236] text-lumen-cyan border-s-lumen-cyan shadow-[inset_0_0_12px_rgba(77,227,255,0.12)]"
                    : isHighlighted
                      ? "bg-shallow/90 text-foam border-s-lumen-pink"
                      : "bg-transparent text-drift-light border-s-transparent hover:bg-shallow/80 hover:text-foam hover:border-s-lumen-pink"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className={`text-xs shrink-0 ${
                      isSelected ? "text-lumen-cyan" : "text-transparent"
                    }`}
                  >
                    ◆
                  </span>
                  <span className="truncate">{opt.label}</span>
                </span>
                {opt.badge && (
                  <span
                    className={`font-mono text-[10px] tracking-widest uppercase px-1.5 py-0.5 border shrink-0 ${
                      isSelected
                        ? "border-lumen-cyan/50 text-lumen-cyan bg-lumen-cyan/10"
                        : "border-line text-drift"
                    }`}
                  >
                    {opt.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
