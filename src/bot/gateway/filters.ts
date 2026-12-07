import crypto from 'node:crypto';
import type { MarketMode, SymbolFilter } from '../types';

export const DEFAULT_SYMBOL_FILTERS: Record<string, SymbolFilter> = {
  BTCUSDT: {
    symbol: 'BTCUSDT',
    baseAsset: 'BTC',
    quoteAsset: 'USDT',
    tickSize: 0.01,
    stepSize: 0.00001,
    minQty: 0.00001,
    maxQty: 9000,
    minNotional: 10,
    pricePrecision: 2,
    quantityPrecision: 5,
  },
  ETHUSDT: {
    symbol: 'ETHUSDT',
    baseAsset: 'ETH',
    quoteAsset: 'USDT',
    tickSize: 0.01,
    stepSize: 0.0001,
    minQty: 0.0001,
    maxQty: 50000,
    minNotional: 10,
    pricePrecision: 2,
    quantityPrecision: 4,
  },
  SOLUSDT: {
    symbol: 'SOLUSDT',
    baseAsset: 'SOL',
    quoteAsset: 'USDT',
    tickSize: 0.01,
    stepSize: 0.01,
    minQty: 0.01,
    maxQty: 250000,
    minNotional: 10,
    pricePrecision: 2,
    quantityPrecision: 2,
  },
  BNBUSDT: {
    symbol: 'BNBUSDT',
    baseAsset: 'BNB',
    quoteAsset: 'USDT',
    tickSize: 0.01,
    stepSize: 0.001,
    minQty: 0.001,
    maxQty: 100000,
    minNotional: 10,
    pricePrecision: 2,
    quantityPrecision: 3,
  },
};

export function countDecimals(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 0;
  const normalized = step.toExponential();
  if (normalized.includes('e-')) {
    const exp = Number(normalized.split('e-')[1]);
    return Number.isFinite(exp) ? exp : 0;
  }
  const str = String(step);
  const dot = str.indexOf('.');
  return dot === -1 ? 0 : str.length - dot - 1;
}

export function roundToStep(value: number, step: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(step) || step <= 0) {
    return 0;
  }
  const decimals = countDecimals(step);
  const scale = Math.pow(10, decimals);
  const scaledValue = Math.floor(value * scale + 1e-8);
  const scaledStep = Math.round(step * scale);
  if (scaledStep <= 0) return 0;
  const floored = Math.floor(scaledValue / scaledStep) * scaledStep;
  return Number((floored / scale).toFixed(decimals));
}

export interface FilterValidationResult {
  valid: boolean;
  adjustedPrice: number;
  adjustedQty: number;
  notional: number;
  errors: string[];
}

export function normalizeAndValidateOrder(
  price: number,
  quantity: number,
  filter: SymbolFilter
): FilterValidationResult {
  const errors: string[] = [];

  if (!Number.isFinite(price) || price <= 0) {
    errors.push(`Price must be positive (got ${price}).`);
  }
  if (!Number.isFinite(quantity) || quantity <= 0) {
    errors.push(`Quantity must be positive (got ${quantity}).`);
  }

  const adjustedPrice = roundToStep(price, filter.tickSize);
  const adjustedQty = roundToStep(quantity, filter.stepSize);
  const notional = Number((adjustedPrice * adjustedQty).toFixed(6));

  if (adjustedPrice <= 0) {
    errors.push(`Price rounds below tickSize ${filter.tickSize}.`);
  }
  if (adjustedQty < filter.minQty) {
    errors.push(
      `Quantity ${adjustedQty} is below minQty ${filter.minQty} (stepSize ${filter.stepSize}).`
    );
  }
  if (adjustedQty > filter.maxQty) {
    errors.push(`Quantity ${adjustedQty} exceeds maxQty ${filter.maxQty}.`);
  }
  if (notional < filter.minNotional) {
    errors.push(
      `Order notional $${notional.toFixed(2)} is below minNotional $${filter.minNotional.toFixed(2)}.`
    );
  }

  return {
    valid: errors.length === 0,
    adjustedPrice,
    adjustedQty,
    notional,
    errors,
  };
}

export function generateClientOrderId(mode: MarketMode, prefix: string = 'AEGIS'): string {
  const tag = mode === 'futures' ? 'F' : 'S';
  const ts = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  const safePrefix = prefix.replace(/[^A-Za-z0-9]/g, '').slice(0, 6) || 'AEGIS';
  return `${safePrefix}_${tag}_${ts}_${rand}`.slice(0, 36);
}
