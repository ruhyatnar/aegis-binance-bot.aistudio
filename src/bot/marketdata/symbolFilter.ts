import type { SymbolFilter } from '../types';

export function normalizeTickerQuery(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s/_-]+/g, '');
}

export function filterWatchedSymbols(
  symbols: string[],
  rawQuery: string,
  filters?: Record<string, SymbolFilter>
): string[] {
  const query = normalizeTickerQuery(rawQuery);
  if (!query) return symbols;

  const scored: Array<{ symbol: string; rank: number; index: number }> = [];

  symbols.forEach((symbol, index) => {
    const upperSym = symbol.toUpperCase();
    const base = filters?.[symbol]?.baseAsset?.toUpperCase() ?? upperSym.replace(/USDT$/, '');
    const quote = filters?.[symbol]?.quoteAsset?.toUpperCase() ?? 'USDT';

    if (upperSym === query || base === query) {
      scored.push({ symbol, rank: 0, index });
    } else if (upperSym.startsWith(query) || base.startsWith(query)) {
      scored.push({ symbol, rank: 1, index });
    } else if (upperSym.includes(query) || `${base}${quote}`.includes(query)) {
      scored.push({ symbol, rank: 2, index });
    }
  });

  scored.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return scored.map((entry) => entry.symbol);
}
