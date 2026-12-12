import { FX_BASE, convertMinor, type FxSnapshot } from "../billing/fx.js";
import { isCurrency, type Currency } from "../billing/currency.js";

export function displayCurrency(homeCurrency: unknown): Currency {
  const code = String(homeCurrency ?? "").toUpperCase();
  return isCurrency(code) ? code : FX_BASE;
}

export function toDisplayMinor(
  amountMinor: number,
  currency: string,
  target: Currency,
  rates: FxSnapshot | null,
): number | null {
  const from = currency.toUpperCase();
  if (from === target) return amountMinor;
  if (!isCurrency(from) || !rates) return null;
  const usd = rates.rates.USD;
  if (!usd || !Number.isFinite(usd)) return null;
  const inBase = from === FX_BASE ? amountMinor : Math.round(amountMinor / usd);
  return target === FX_BASE ? inBase : convertMinor(inBase, target, rates);
}
