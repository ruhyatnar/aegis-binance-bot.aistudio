import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import type { BookTicker, StrategySignal } from '../shared/apiTypes';

interface SymbolSearchBarProps {
  query: string;
  onQueryChange: (next: string) => void;
  totalCount: number;
  filteredSymbols: string[];
  selectedSymbol: string;
  tickers: Record<string, BookTicker>;
  lastSignals?: Record<string, StrategySignal>;
  onSelectSymbol: (symbol: string) => void;
}

export function SymbolSearchBar({
  query,
  onQueryChange,
  totalCount,
  filteredSymbols,
  selectedSymbol,
  tickers,
  lastSignals,
  onSelectSymbol,
}: SymbolSearchBarProps) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query, filteredSymbols.length]);

  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open]);

  const handleSelect = (symbol: string) => {
    onSelectSymbol(symbol);
    setOpen(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setHighlightedIndex((prev) =>
        filteredSymbols.length > 0 ? (prev + 1) % filteredSymbols.length : 0
      );
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setHighlightedIndex((prev) =>
        filteredSymbols.length > 0
          ? (prev - 1 + filteredSymbols.length) % filteredSymbols.length
          : 0
      );
      return;
    }
    if (event.key === 'Enter' && open && filteredSymbols.length > 0) {
      event.preventDefault();
      const target = filteredSymbols[highlightedIndex] ?? filteredSymbols[0];
      if (target) {
        handleSelect(target);
      }
    }
  };

  const isFiltered = query.trim().length > 0;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex items-center gap-2 text-xs">
        <span className="font-display font-semibold uppercase tracking-wide text-slate-300">
          Watched Tickers
        </span>
        <span className="text-slate-600" aria-hidden="true">
          ·
        </span>
        <span className="font-mono-num text-slate-400" data-testid="watched-ticker-count">
          {isFiltered
            ? `${filteredSymbols.length} / ${totalCount} matching`
            : `${totalCount} pairs`}
        </span>
      </div>

      <div ref={containerRef} className="relative w-full sm:w-72">
        <div className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label="Filter or select watched ticker"
            aria-expanded={open}
            aria-controls="watched-symbol-listbox"
            aria-autocomplete="list"
            data-testid="symbol-filter-input"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(event) => {
              onQueryChange(event.target.value);
              setOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Filter or select ticker (BTC, ETH...)"
            className="w-full rounded-md border border-[#243045] bg-[#121721] py-1.5 pl-8 pr-14 text-xs text-slate-100 placeholder:text-slate-500 transition-colors focus:border-amber-400 focus:outline-none"
          />

          <div className="absolute right-1.5 flex items-center gap-0.5">
            {isFiltered && (
              <button
                type="button"
                aria-label="Clear ticker filter"
                data-testid="symbol-filter-clear"
                onClick={() => {
                  onQueryChange('');
                  inputRef.current?.focus();
                }}
                className="rounded p-1 text-slate-400 hover:bg-[#1C2433] hover:text-slate-100"
              >
                <X className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              aria-label="Toggle symbol dropdown"
              data-testid="symbol-dropdown-toggle"
              onClick={() => setOpen((prev) => !prev)}
              className="rounded p-1 text-slate-400 hover:bg-[#1C2433] hover:text-slate-100"
            >
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
              />
            </button>
          </div>
        </div>

        {open && (
          <ul
            id="watched-symbol-listbox"
            role="listbox"
            data-testid="symbol-dropdown-list"
            className="absolute right-0 top-full z-30 mt-1.5 max-h-60 w-full overflow-y-auto rounded-lg border border-[#243045] bg-[#121721] p-1 shadow-xl shadow-black/50"
          >
            {filteredSymbols.length === 0 ? (
              <li className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs text-slate-500">
                <span className="truncate">No matches for &ldquo;{query.trim()}&rdquo;</span>
                <button
                  type="button"
                  onClick={() => {
                    onQueryChange('');
                    setOpen(false);
                  }}
                  className="shrink-0 text-amber-400 hover:text-amber-300"
                >
                  Clear
                </button>
              </li>
            ) : (
              filteredSymbols.map((sym, idx) => {
                const tick = tickers[sym];
                const signal = lastSignals?.[sym];
                const isSelected = sym === selectedSymbol;
                const isHighlighted = idx === highlightedIndex;

                return (
                  <li key={sym} role="option" aria-selected={isSelected}>
                    <button
                      type="button"
                      data-testid={`symbol-option-${sym}`}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => handleSelect(sym)}
                      className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                        isHighlighted ? 'bg-[#1A2233]' : 'hover:bg-[#171E2C]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="font-display font-semibold text-slate-100">{sym}</span>
                        {signal && signal.action !== 'HOLD' && (
                          <span
                            className={`text-[10px] font-medium ${
                              signal.action === 'BUY' ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {signal.action}
                          </span>
                        )}
                      </span>
                      <span className="flex items-center gap-2 shrink-0 font-mono-num">
                        <span className="text-slate-200">
                          {tick
                            ? `$${tick.midPrice.toLocaleString(undefined, {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}`
                            : '—'}
                        </span>
                        {isSelected ? (
                          <Check className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                        ) : (
                          <span className="w-3.5" aria-hidden="true" />
                        )}
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
