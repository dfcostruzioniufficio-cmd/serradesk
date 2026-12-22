import { calculateQuoteSummary, ivaDelPreventivo } from '../hooks/usePricingEngine';
import { isClientePuntoAlluminio } from './personalizzazioni';

/**
 * Da una riga dell'archivio ai dati che servono al foglio del cliente. Lo
 * usano il PDF scaricato dagli Ordini e il link con "Accetto", cosi' i due
 * dicono la stessa cosa. Se non si puo' fare torna `{ avviso }`, da mostrare.
 */
export function preparaPreventivo(o) {
  const tutti = o.items || [];
  // Le richieste arrivate dal sito hanno articoli in un altro formato, che
  // il preventivatore converte quando le apre.
  if (tutti.some(i => i?.type === 'item' || i?.type === 'note')) {
    return { avviso: 'Questa richiesta arriva dal sito: aprila una volta con "Riapri e modifica" e salvala, poi riprova da qui.' };
  }
  const meta = tutti.find(i => i?.type === 'metadata') || {};
  const articoli = tutti.filter(i => i && i.type !== 'metadata');
  if (!articoli.length) return { avviso: 'Questo preventivo non ha articoli.' };

  const sconto = Number(meta.discount) || 0;
  const iva = ivaDelPreventivo(meta, articoli, o.totale, 22);
  const totali = calculateQuoteSummary(articoli, sconto, iva);
  // Nessuno vede questo foglio prima che parta: se i conti rifatti non danno
  // il totale che c'e' in archivio, meglio non mandarlo.
  // Scritto cosi' anche un totale che non e' un numero si ferma qui.
  if (!(Math.abs(totali.totalePreventivo - (Number(o.totale) || 0)) <= 0.01)) {
    return { avviso: 'Questo preventivo va aperto e salvato di nuovo ("Riapri e modifica"), poi riprova da qui.' };
  }
  const cd = meta.clientData || {};
  return {
    riferimento: meta.riferimento,
    quoteData: {
      clientName: o.cliente || 'Cliente non specificato',
      clientAddress: cd.address,
      clientVat: cd.vat,
      clientPhone: cd.phone,
      clientEmail: cd.email,
      items: articoli,
      note: meta.note || '',
      riferimento: meta.riferimento || '',
      numeroPreventivo: o.numero ? { numero: o.numero, anno: o.anno } : null,
      sconto,
      iva,
      ...totali,
      ivaNascosta: !!meta.ivaNascosta,
    },
  };
}

// Dati di lavoro che nel foglio non si vedono: il link lo apre il cliente, e
// chi sa guardare dentro la pagina leggerebbe i prezzi base del listino.
const INTERNI = new Set(['basePrice', 'base_price', 'isManualBasePrice', 'user_id', 'sistemaCamId', 'note_tecniche', 'pagamenti']);
export function senzaDatiInterni(v) {
  if (Array.isArray(v)) return v.map(senzaDatiInterni);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !INTERNI.has(k)).map(([k, x]) => [k, senzaDatiInterni(x)]));
}

/** La copia che il link mostra al cliente. Il logo lo aggiunge il database. */
export function copiaPerIlLink(quoteData, userSettings, userEmail) {
  const s = userSettings || {};
  const email = String(userEmail || '');
  return {
    // La foto sta due volte in ogni articolo, e il foglio legge la prima: la
    // seconda raddoppierebbe solo il peso della pagina.
    quoteData: senzaDatiInterni({
      ...quoteData,
      items: quoteData.items.map(i => (i.customImage && i.rawInput ? { ...i, rawInput: { ...i.rawInput, customImage: undefined } } : i)),
    }),
    azienda: {
      company_name: s.company_name, vat_number: s.vat_number, address: s.address, legal_address: s.legal_address,
      referente: s.referente, phone: s.phone, email: s.email, website: s.website,
    },
    // L'email di accesso esce solo per chi ha un foglio personalizzato, che
    // il template riconosce da li'.
    account: isClientePuntoAlluminio(email) || email.includes('dfcostruzioni') ? email : '',
  };
}
