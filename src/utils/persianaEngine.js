/**
 * Riconosce le persiane e gli scuroni fra gli articoli del preventivo: il
 * prezzo li conta a parte (vedi usePricingEngine).
 *
 * Qui c'era anche la distinta di taglio delle persiane, tolta con il resto
 * della distinta a dicembre 2026.
 */
export function ePersiana(item) {
  return String(item?.apertura || '').toLowerCase().includes('persiana');
}
