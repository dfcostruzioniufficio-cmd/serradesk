import React, { useState, useRef, useLayoutEffect } from 'react';
import WindowPreview from './WindowPreview';
import CompostoPreview from './CompostoPreview';
import ShutterPreview from './ShutterPreview';
import CassonettoPreview from './CassonettoPreview';
import BlindataPreview from './BlindataPreview';
import PulsarPreviewPage from './preventivi/PulsarPreviewPage';
import { calculateItemMq, riepilogoPerTipo } from '../hooks/usePricingEngine';
import { isClientePuntoAlluminio } from '../lib/personalizzazioni';

export default function QuotePDFTemplate({ quoteData, userSettings, userEmail, isExporting, includeRecap }) {
  const {
    clientName,
    clientAddress,
    clientVat,
    clientPhone,
    clientEmail,
    riferimento,
    numeroPreventivo,
    items,
    note,
    sconto,
    iva,
    imponibile,
    scontoAmount,
    imponibileScontato,
    totaleIva,
    totalePreventivo,
    // Solo imponibile: niente riga IVA, il totale e' l'imponibile scontato.
    ivaNascosta = false
  } = quoteData;

  const actualItems = items || [];
  // Il riferimento distingue piu' preventivi allo stesso cliente (es. due
  // lotti dello stesso cantiere) senza sporcare il nome del cliente.
  const rif = String(riferimento || '').trim();
  // Numero progressivo dato dal database ("42/2026"); finche' il preventivo
  // non e' salvato in archivio la riga non si stampa.
  const numeroDoc = numeroPreventivo?.numero ? `${numeroPreventivo.numero}/${numeroPreventivo.anno}` : '';
  const rigaNumero = numeroDoc ? (
    <p>N. Preventivo: <span className="font-bold text-gray-900">{numeroDoc}</span></p>
  ) : null;
  const rigaRiferimento = rif ? (
    <p>Riferimento: <span className="font-bold text-gray-900 [overflow-wrap:anywhere]">{rif}</span></p>
  ) : null;
  const discountPercent = sconto || 0;
  const cData = {
    address: clientAddress,
    vat: clientVat,
    phone: clientPhone,
    email: clientEmail
  };

  // Titolo e sottotitolo come vanno letti dal cliente. Si ripuliscono qui, al
  // momento di stampare, cosi' si correggono anche i preventivi gia' salvati:
  // il cassonetto non ha ante, e "Profilo Personalizzato" non dice niente.
  const titoloArticolo = (item) => {
    let t = item.description2 || `${item.apertura || ''} ${item.numAnte ? item.numAnte + ' Ante' : ''}`.trim();
    // Gli articoli salvati prima avevano "BATTENTE 5 ANTE: ANTE 2, 3 E 4
    // FISSE; ...": il prefisso ripeteva quello che l'elenco gia' dice.
    t = t.replace(/^.*?\d+ ANT[AE]: (?=ANT[AE] \d)/, '');
    return item.apertura === 'Cassonetto' ? t.replace(/\s+\d+\s+ANT[AE]\b/i, '') : t;
  };
  const sottotitoloArticolo = (text) => String(text || '')
    .replace(/\s*-\s*Profilo Personalizzato$/i, '')
    .replace(/^Profilo Personalizzato$/i, '');

  const formatCurrency = (value) => {
    return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(value);
  };

  const formatNumber = (value) => {
    return new Intl.NumberFormat('it-IT', { style: 'decimal', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  };

  // I pezzi restano interi ("2 pz"); le voci a misura, come le tapparelle al
  // m², portano i decimali ("43,43 m²").
  const formatQta = (value) => {
    const n = Number(value) || 0;
    return Number.isInteger(n) ? String(n) : formatNumber(n);
  };

  const maxQuoteWidth = Math.max(1000, ...actualItems.map(i => Number(i.width) || 0));
  const maxQuoteHeight = Math.max(1000, ...actualItems.map(i => Number(i.height) || 0));

  const maxRatio = maxQuoteWidth / maxQuoteHeight;
  const MAX_W = 160;
  const MAX_H = 200;
  let maxBoundingH;
  if (maxRatio > MAX_W / MAX_H) { 
    maxBoundingH = MAX_W / maxRatio; 
  } else { 
    maxBoundingH = MAX_H; 
  }

  // Stima "a peso" usata SOLO nel primissimo render, prima che la
  // misurazione reale (sotto) sia disponibile. Con useLayoutEffect lo
  // scarto tra questa stima e il layout reale si risolve nello stesso
  // ciclo, prima che il browser dipinga: l'utente non la vede mai.
  const getPagesEstimate = () => {
    const pages = [];
    let remaining = [...actualItems];

    while (remaining.length > 0) {
      let currentPageItems = [];
      let currentWeight = 0;
      let maxWeight = pages.length === 0 ? 1.0 : 1.3;

      while (remaining.length > 0) {
        const item = remaining[0];
        let itemWeight = 0.35;

        if (item.type === 'complemento') {
          itemWeight = 0.2;
        } else if (item.type === 'custom') {
          const descLen = (item.customDescription || '').length;
          itemWeight = 0.15 + (Math.floor(descLen / 100) * 0.05);
        }

        if (currentWeight + itemWeight <= maxWeight || currentPageItems.length === 0) {
          currentPageItems.push(remaining.shift());
          currentWeight += itemWeight;
        } else {
          break;
        }
      }

      pages.push({ isFirst: pages.length === 0, items: currentPageItems });
    }

    if (pages.length === 0) pages.push({ isFirst: true, items: [] });
    return pages;
  };

  // --- Paginazione basata su altezze REALMENTE renderizzate ---
  // Invece di indovinare quanto spazio occupa un articolo, misuriamo
  // dal vero DOM (header, riga tabella, ogni articolo, footer, abaco)
  // e impacchettiamo le pagine su queste altezze. Risolve alla radice
  // i tagli del piè di pagina: qualunque combinazione di contenuti,
  // se non ci sta fisicamente, non viene messa su quella pagina.
  const MM_TO_PX = 96 / 25.4;
  const PAGE_CONTENT_PX = (296 - 24) * MM_TO_PX; // 296mm pagina - 12mm x2 padding

  // Le note stanno dentro il blocco di chiusura, che e' gia' misurato nel
  // DOM: cosi' l'impaginazione le conta e non finiscono tagliate a fondo
  // pagina ne' costringono a un foglio in piu' senza motivo.
  const noteScritte = String(note || '').trim();

  // Righe della nota, misurate una per una: un elenco di sessanta voci corte
  // sta dentro il limite di caratteri del campo ma non in una pagina, e la
  // pagina taglia in silenzio. Spezzandola per righe non si perde niente.
  const righeNote = noteScritte ? noteScritte.split('\n') : [];

  const [measured, setMeasured] = useState(null);
  const itemRowRefs = useRef([]);
  const headerFirstRef = useRef(null);
  const headerContRef = useRef(null);
  const tableHeaderRef = useRef(null);
  const footerRef = useRef(null);
  const abacoRef = useRef(null);
  const noteRef = useRef(null);
  const noteRowRefs = useRef([]);
  const chiusuraHeaderRef = useRef(null);
  const recapHeaderFirstRef = useRef(null);
  const recapHeaderContRef = useRef(null);
  const recapTitoloRef = useRef(null);
  const recapTestataRef = useRef(null);
  const recapTotaliRef = useRef(null);
  const recapFooterRef = useRef(null);
  const recapRowRefs = useRef([]);

  const heightSignature = actualItems.map(i => [
    i.id, i.type, i.width, i.height, i.description2, i.description3,
    i.marca, i.colInt, i.colEst, i.bicolore, i.colorName, i.colore, i.vetro, i.hasTraverso,
    i.hasSopraluce, i.customDescription, i.quantity, i.unitPrice, i.trasmittanza,
    // Le note allungano la riga dell'articolo: senza di loro qui, cambiandole
    // l'impaginazione resterebbe quella di prima e l'ultima riga sborderebbe.
    i.noteArticolo ?? i.rawInput?.noteArticolo
  ]).join('|');

  useLayoutEffect(() => {
    setMeasured({
      headerFirstH: headerFirstRef.current?.offsetHeight || 0,
      headerContH: headerContRef.current?.offsetHeight || 0,
      tableHeaderH: tableHeaderRef.current?.offsetHeight || 0,
      footerH: footerRef.current?.offsetHeight || 0,
      abacoH: abacoRef.current?.offsetHeight || 0,
      noteH: noteRef.current?.offsetHeight || 0,
      chiusuraHeaderH: chiusuraHeaderRef.current?.offsetHeight || 0,
      noteRowHeights: righeNote.map((_, i) => noteRowRefs.current[i]?.offsetHeight || 0),
      itemHeights: actualItems.map((_, i) => itemRowRefs.current[i]?.offsetHeight || 0),
      // Il riepilogo prima si impaginava contando righe a numero fisso (13 la
      // prima pagina, 20 le altre, il riquadro dei totali "vale 5 righe"):
      // numeri scritti a mano e tutti e tre sbagliati, per questo il riquadro
      // finiva da solo su una pagina vuota. Ora si misura, come il dettaglio.
      recap: includeRecap ? {
        headerFirstH: recapHeaderFirstRef.current?.offsetHeight || 0,
        headerContH: recapHeaderContRef.current?.offsetHeight || 0,
        titoloH: recapTitoloRef.current?.offsetHeight || 0,
        testataH: recapTestataRef.current?.offsetHeight || 0,
        totaliH: recapTotaliRef.current?.offsetHeight || 0,
        footerH: recapFooterRef.current?.offsetHeight || 0,
        rowHeights: actualItems.map((_, i) => recapRowRefs.current[i]?.offsetHeight || 0)
      } : null
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // Nelle dipendenze niente importi, ma c'e' se lo sconto c'e' o no: senza
    // sconto le righe "Sconto" e "Imponibile scontato" non si stampano e i
    // riquadri dei totali sono piu' bassi. Mettendo lo sconto dopo l'ultimo
    // articolo, senza rimisurare il totale finirebbe fuori pagina.
    // `note` fra le dipendenze: cambiandole cambia l'altezza del blocco di
    // chiusura, e senza rimisurare l'ultima pagina andrebbe in overflow.
    // Lo stesso per ivaNascosta: senza la riga IVA il riepilogo e' piu' basso.
  }, [heightSignature, includeRecap, note, scontoAmount > 0, ivaNascosta, userSettings?.company_name, userSettings?.referente, userSettings?.address, userSettings?.vat_number, userSettings?.legal_address, userSettings?.logo_base64, clientName, rif, numeroDoc, cData.address, cData.vat, cData.phone, cData.email]);

  const getPages = () => {
    if (!measured) return getPagesEstimate();

    const { headerFirstH, headerContH, tableHeaderH, footerH, itemHeights } = measured;
    const pages = [];
    let remaining = actualItems.map((item, i) => ({ item, h: itemHeights[i] || 0 }));

    while (remaining.length > 0) {
      const isFirst = pages.length === 0;
      const headerH = isFirst ? headerFirstH : headerContH;
      const available = PAGE_CONTENT_PX - headerH - tableHeaderH - footerH;
      const currentPageItems = [];
      let used = 0;

      while (remaining.length > 0) {
        const next = remaining[0];
        if (used + next.h <= available || currentPageItems.length === 0) {
          currentPageItems.push(remaining.shift().item);
          used += next.h;
        } else {
          break;
        }
      }

      pages.push({ isFirst, items: currentPageItems, usedH: used, headerH });
    }

    if (pages.length === 0) pages.push({ isFirst: true, items: [], usedH: 0, headerH: measured.headerFirstH });
    return pages;
  };

  const pages = getPages();

  const totalQuadratura = actualItems.reduce((acc, item) => {
    return acc + (calculateItemMq(item) * (item.quantity || 1));
  }, 0);
  const totalPerimetro = actualItems.reduce((acc, item) => item.type === 'custom' ? acc : acc + ((((item.width / 1000) + (item.height / 1000)) * 2) * item.quantity), 0);
  const ivaAmount = totaleIva;
  const totaleIvato = ivaNascosta ? imponibileScontato : totalePreventivo;
  const etichettaTotale = ivaNascosta ? 'Totale IVA esclusa' : 'Totale da pagare';
  // Infissi e persiane insieme: m² e imponibile si danno separati, perche'
  // sommati non dicono niente. Con un solo tipo il riepilogo resta com'era.
  const perTipo = riepilogoPerTipo(actualItems);
  const diviso = perTipo.length > 1;
  const mqPerTipo = perTipo.filter((t) => t.mq > 0);

  // Righe di riepilogo compatte: altezza uniforme, a differenza delle
  // pagine di dettaglio che usano pesi diversi per articolo.
  const RECAP_ROWS_FIRST_PAGE = 13;
  const RECAP_ROWS_OTHER_PAGE = 20;
  const RECAP_TOTALS_ROW_EQUIVALENT = 5; // spazio verticale del box totali, in "righe"

  /**
   * Impaginazione del riepilogo sulle altezze vere. Due regole:
   * - i totali stanno con le righe finche' ci stanno davvero;
   * - se proprio serve una pagina in piu', non ci va il solo riquadro dei
   *   totali: si porta dietro meta' delle righe, cosi' non si stampa mai una
   *   pagina quasi bianca con dentro un rettangolo.
   */
  const getRecapPagesMisurate = (m) => {
    const spazio = (isFirst) => (
      PAGE_CONTENT_PX - (isFirst ? m.headerFirstH + m.titoloH : m.headerContH) - m.footerH - m.testataH
    );

    const pagine = [];
    const rimanenti = actualItems.map((item, i) => ({ item, h: m.rowHeights[i] || 0 }));
    while (rimanenti.length > 0) {
      const isFirst = pagine.length === 0;
      const disponibile = spazio(isFirst);
      const righe = [];
      let usato = 0;
      while (rimanenti.length > 0 && (usato + rimanenti[0].h <= disponibile || righe.length === 0)) {
        usato += rimanenti[0].h;
        righe.push(rimanenti.shift());
      }
      pagine.push({ righe, isFirst, showTotals: false, usato, disponibile });
    }
    if (pagine.length === 0) {
      pagine.push({ righe: [], isFirst: true, showTotals: false, usato: 0, disponibile: spazio(true) });
    }

    const ultima = pagine[pagine.length - 1];
    if (!ultima.righe.length || ultima.usato + m.totaliH <= ultima.disponibile) {
      ultima.showTotals = true;
    } else {
      const disponibileNuova = spazio(false) - m.totaliH;
      const nuova = { righe: [], isFirst: false, showTotals: true, usato: 0, disponibile: disponibileNuova };
      const quante = Math.max(1, Math.ceil(ultima.righe.length / 2));
      // Sulla prima pagina resta sempre almeno una riga: senza, si
      // stamperebbe un foglio con la sola intestazione. Sulle altre si puo'
      // svuotare, tanto poi la pagina vuota si butta.
      const restaAlmeno = ultima.isFirst ? 1 : 0;
      while (nuova.righe.length < quante && ultima.righe.length > restaAlmeno) {
        const riga = ultima.righe[ultima.righe.length - 1];
        if (nuova.usato + riga.h > disponibileNuova) break;
        nuova.righe.unshift(ultima.righe.pop());
        nuova.usato += riga.h;
        ultima.usato -= riga.h;
      }
      pagine.push(nuova);
      // Se le righe sono passate tutte di la', la pagina svuotata non serve
      // piu'. Puo' restare a zero righe solo la pagina nuova, e solo se non
      // c'era una sola riga spostabile: allora si stampa col solo riquadro.
      // E' brutto, ma l'alternativa - infilare i totali dove non ci stanno -
      // li taglierebbe a meta', e un totale tagliato va al cliente.
      if (nuova.righe.length && !ultima.righe.length) pagine.splice(pagine.length - 2, 1);
    }

    return pagine.map((p) => ({ items: p.righe.map((r) => r.item), isFirst: p.isFirst, showTotals: p.showTotals }));
  };

  const getRecapPages = () => {
    if (!includeRecap) return [];
    if (measured?.recap?.rowHeights?.length === actualItems.length && measured.recap.testataH > 0) {
      return getRecapPagesMisurate(measured.recap);
    }
    const recapPages = [];
    let remaining = [...actualItems];
    let isFirst = true;
    while (remaining.length > 0) {
      const capacity = isFirst ? RECAP_ROWS_FIRST_PAGE : RECAP_ROWS_OTHER_PAGE;
      recapPages.push({ items: remaining.splice(0, capacity), isFirst, showTotals: false });
      isFirst = false;
    }
    if (recapPages.length === 0) {
      recapPages.push({ items: [], isFirst: true, showTotals: false });
    }
    const lastPage = recapPages[recapPages.length - 1];
    const lastCapacity = lastPage.isFirst ? RECAP_ROWS_FIRST_PAGE : RECAP_ROWS_OTHER_PAGE;
    if (lastCapacity - lastPage.items.length >= RECAP_TOTALS_ROW_EQUIVALENT) {
      lastPage.showTotals = true;
    } else {
      recapPages.push({ items: [], isFirst: false, showTotals: true });
    }
    return recapPages;
  };

  const recapPages = getRecapPages();
  const recapPageCount = recapPages.length;

  // Le note stanno sull'articolo, e sui preventivi salvati prima che il campo
  // esistesse sull'oggetto vero e proprio restano nel rawInput. Si disegnano
  // uguali in tutti i tipi di riga, serramenti e non.
  const noteDi = (item) => (item.noteArticolo ?? item.rawInput?.noteArticolo ?? '').trim();
  const rigaNoteArticolo = (testo) => testo ? (
    // La barra arriva un filo sopra e un filo sotto il testo. In pagina il
    // testo sta esattamente in mezzo alla riga, ma html2canvas lo disegna
    // qualche pixel piu' in basso quando genera il PDF: con la barra alta
    // quanto la riga, li' si vedeva sfalsata. Con due pixel di respiro lo
    // scarto del renderer non si nota piu'.
    <p className="mt-2 py-[2px] text-[9.5px] leading-snug text-slate-600 whitespace-pre-wrap break-words border-l-2 border-amber-300 pl-2">
      {testo}
    </p>
  ) : null;

  const renderItemRow = (item, index) => {
    const totale = item.unitPrice * item.quantity;

    if (item.type === 'custom') {
      return (
        <div key={index} className="flex border-b border-gray-200 py-3 break-inside-avoid items-center px-2">
          <div className="w-8 shrink-0 flex justify-center">
            <svg width="24" height="24" viewBox="0 0 24 24" className="overflow-visible">
              <defs>
                <linearGradient id={`gradNum_custom_${index}`} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#2563eb" />
                  <stop offset="100%" stopColor="#4338ca" />
                </linearGradient>
              </defs>
              <circle cx="12" cy="12" r="12" fill={`url(#gradNum_custom_${index})`} stroke="#eff6ff" strokeWidth="2" />
              <text x="12" y="16" fill="#ffffff" fontSize="12" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">{item.id}</text>
            </svg>
          </div>
          <div className="flex-1 min-w-0 px-4">
            {item.titolo && <h3 className="font-bold text-gray-900 text-[13px] mb-1 uppercase tracking-wide">{item.titolo}</h3>}
            <p className="text-gray-600 text-xs whitespace-pre-wrap leading-relaxed">{item.customDescription}</p>
            {rigaNoteArticolo(noteDi(item))}
          </div>
          <div className="w-24 text-right px-2 text-sm text-gray-600">{formatCurrency(item.unitPrice)}</div>
          <div className="w-16 text-center px-2 text-sm text-gray-600">{formatQta(item.quantity)} {item.unita || 'pz'}</div>
          <div className="w-28 text-right font-bold text-base text-gray-900 pr-2">{formatCurrency(totale)}</div>
        </div>
      );
    }

    if (item.type === 'complemento') {
      const areaMatch = item.description2.match(/\((.*?)\)/);
      const areaText = areaMatch ? areaMatch[1] : `Prezzo a Corpo`;

      return (
        <div key={index} className="flex border-b border-gray-200 py-6 break-inside-avoid items-center px-2">
          <div className="w-8 shrink-0 flex justify-center">
            <svg width="24" height="24" viewBox="0 0 24 24" className="overflow-visible">
              <defs>
                <linearGradient id={`gradNum_comp_${index}`} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#2563eb" />
                  <stop offset="100%" stopColor="#4338ca" />
                </linearGradient>
              </defs>
              <circle cx="12" cy="12" r="12" fill={`url(#gradNum_comp_${index})`} stroke="#eff6ff" strokeWidth="2" />
              <text x="12" y="16" fill="#ffffff" fontSize="12" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">{item.id}</text>
            </svg>
          </div>
          <div className="flex-1 px-4 flex gap-4">
            <div className="w-[180px] shrink-0 flex items-center justify-center bg-gray-50 rounded-lg border border-gray-100 p-2 min-h-[100px]">
              <p className="font-bold text-xs text-center text-gray-700">{sottotitoloArticolo(item.description3)}</p>
            </div>
            <div className="flex-1">
              <h3 className="font-bold text-gray-900 text-sm mb-3 uppercase">{item.model || 'Complemento'}</h3>
              <div className="space-y-2 text-[10px]">
                <div className="flex flex-col border-b border-gray-100 pb-1">
                  <span className="text-gray-400 font-semibold uppercase tracking-wider text-[8px]">Misure</span>
                  <span className="font-bold text-gray-800 text-xs">L {item.width} x H {item.height} mm</span>
                </div>
                {item.colInt && (
                  <div className="flex flex-col border-b border-gray-100 pb-1">
                    <span className="text-gray-400 font-semibold uppercase tracking-wider text-[8px]">Finitura</span>
                    <span className="font-bold text-gray-800">{item.colInt}</span>
                  </div>
                )}
                <div className="flex flex-col border-b border-gray-100 pb-1">
                  <span className="text-gray-400 font-semibold uppercase tracking-wider text-[8px]">Dettaglio</span>
                  <span className="font-bold text-gray-800">{areaText}</span>
                </div>
              </div>
              {rigaNoteArticolo(noteDi(item))}
            </div>
          </div>
          <div className="w-24 text-right px-2 text-sm text-gray-600">{formatCurrency(item.unitPrice)}</div>
          <div className="w-16 text-center px-2 text-sm text-gray-600">{item.quantity}</div>
          <div className="w-28 text-right font-bold text-base text-gray-900 pr-2">{formatCurrency(totale)}</div>
        </div>
      );
    }

    const mq = calculateItemMq(item);
    const superficie = mq.toFixed(2);
    const perimetro = (((item.width / 1000) + (item.height / 1000)) * 2).toFixed(1);

    const topIsPanel = item.vetro ? (item.vetro.toLowerCase().includes('pannell') || item.vetro.toLowerCase().includes('cieco')) : false;
    const bottomIsPanel = item.hasTraverso && item.vetroInferioreNome ? (item.vetroInferioreNome.toLowerCase().includes('pannell') || item.vetroInferioreNome.toLowerCase().includes('cieco')) : topIsPanel;

    const isShutter = item.apertura === 'Persiana' || item.apertura === 'Persiana Balcone';
    const isBlindata = item.apertura?.toLowerCase() === 'porta blindata';

    const mainTitle = titoloArticolo(item);
    const subTitle = item.description3 !== undefined ? sottotitoloArticolo(item.description3) : item.description1;

    return (
      <div key={index} className="flex border-b border-gray-100 py-3 px-2 break-inside-avoid items-start">
        <div className="w-8 shrink-0 flex justify-center pt-1">
          <svg width="24" height="24" viewBox="0 0 24 24" className="overflow-visible">
            <defs>
              <linearGradient id={`gradNum_${index}`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#2563eb" />
                <stop offset="100%" stopColor="#4338ca" />
              </linearGradient>
            </defs>
            <circle cx="12" cy="12" r="12" fill={`url(#gradNum_${index})`} stroke="#eff6ff" strokeWidth="2" />
            <text x="12" y="16" fill="#ffffff" fontSize="12" fontWeight="bold" textAnchor="middle" fontFamily="sans-serif">{item.id}</text>
          </svg>
        </div>
        
        <div className="flex-1 px-2 flex gap-4">
          <div className="w-[160px] shrink-0 bg-white border border-slate-200 p-2 text-center flex items-center justify-center min-h-[120px]">
            <div style={{ display: 'inline-block' }}>
            {isBlindata ? (
              <BlindataPreview frameColor={item.previewColor || item.frameColor} width={item.width} height={item.height} handlePosition={item.handlePosition} maniglioneAntipanico={item.maniglioneAntipanico} maxQuoteWidth={maxQuoteWidth} maxQuoteHeight={maxQuoteHeight} isExporting={isExporting} />
            ) : isShutter ? (
              <ShutterPreview numAnte={item.numAnte} frameColor={item.previewColor || item.frameColor} accessoriColore={item.previewAccessoriColor || item.accessori} width={item.width} height={item.height} hasTraverso={item.hasTraverso} anteWidths={item.anteAsimmetriche ? item.anteWidths : null} paneConfigs={item.paneConfigs} maxQuoteWidth={maxQuoteWidth} maxQuoteHeight={maxQuoteHeight} isExporting={isExporting} />
            ) : item.apertura === 'Cassonetto' ? (
              <CassonettoPreview width={item.width} height={item.height} maxQuoteWidth={maxQuoteWidth} maxQuoteHeight={maxQuoteHeight} isExporting={isExporting} />
            ) : item.apertura?.toLowerCase() === 'tapparella' ? (
              <div className="flex flex-col items-center justify-center text-center p-2">
                {/* Disegno schematico: per le tapparelle non esiste un
                    componente di anteprima, ma un'emoji in un documento
                    mandato al cliente non è accettabile. */}
                <svg width="86" height="104" viewBox="0 0 86 104" className="mb-1">
                  <rect x="3" y="3" width="80" height="88" fill="#f1f5f9" stroke="#94a3b8" strokeWidth="2" />
                  {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                    <line key={i} x1="7" y1={14 + i * 11} x2="79" y2={14 + i * 11} stroke="#cbd5e1" strokeWidth="2" />
                  ))}
                  <rect x="3" y="91" width="80" height="9" fill="#94a3b8" />
                </svg>
                <span className="text-[10px] font-bold text-slate-500">TAPPARELLA</span>
              </div>
            ) : (item.composto && (item.moduli || item.rawInput?.moduli)) ? (
              <CompostoPreview
                width={item.width} height={item.height}
                moduli={item.moduli || item.rawInput?.moduli}
                accoppiamento={item.accoppiamentoMm || item.rawInput?.accoppiamentoMm}
                profilo={item.sistema_cam}
                frameColor={item.previewColor || item.frameColor}
                accessoriColore={item.previewAccessoriColor || item.accessori}
                maxQuoteWidth={maxQuoteWidth} maxQuoteHeight={maxQuoteHeight} isExporting={isExporting} />
            ) : (
              <WindowPreview numAnte={item.numAnte} apertura={item.apertura} antaRibalta={item.antaRibalta} soloRibalta={item.soloRibalta} frameColor={item.previewColor || item.frameColor} accessoriColore={item.previewAccessoriColor || item.accessori} width={item.width} height={item.height} hasTraverso={item.hasTraverso} traversoHeight={item.traversoHeight} topIsPanel={topIsPanel} bottomIsPanel={bottomIsPanel} hasSopraluce={item.hasSopraluce} sopraluceHeight={item.sopraluceHeight} sopraluceDivisioni={item.sopraluceDivisioni} handlePosition={item.handlePosition} paneConfigs={item.paneConfigs} anteWidths={item.anteAsimmetriche ? item.anteWidths : null} anteSovrapposte={!!item.anteSovrapposte} maniglioneAntipanico={item.maniglioneAntipanico} maniglioneAnte={item.maniglioneAnte} profilo={item.sistema_cam} disegnoLibero={item.disegnoLibero} maxQuoteWidth={maxQuoteWidth} maxQuoteHeight={maxQuoteHeight} isExporting={isExporting} />
            )}
            </div>
          </div>
          
          <div className="flex-1 min-w-0 pr-2">
            <h3 className="font-extrabold text-slate-900 text-[13px] uppercase leading-tight tracking-wide mb-1">
              {mainTitle}
            </h3>
            {subTitle && <p className="text-[10px] text-indigo-600 font-bold mb-1 uppercase tracking-wider">{subTitle}</p>}
            
            <div className={`grid grid-cols-2 gap-x-3 gap-y-2`}>
              <div className="flex flex-col bg-slate-50 rounded-md px-2 py-1.5 border border-slate-100">
                <span className="text-indigo-400/80 font-bold uppercase tracking-wider text-[6px] mb-[2px]">Misure Telaio</span>
                <span className="font-bold text-slate-800 text-[10px] leading-tight">L {item.width} x H {item.height} mm</span>
              </div>
              
              {item.marca && (
                <div className="flex flex-col bg-slate-50 rounded-md px-2 py-1.5 border border-slate-100">
                  <span className="text-indigo-400/80 font-bold uppercase tracking-wider text-[6px] mb-[2px]">Marca Profilo</span>
                  <span className="font-bold text-slate-800 text-[10px] leading-tight pr-2">{item.marca}</span>
                </div>
              )}
              
              {item.bicolore && item.colEst ? (
                <div className="flex flex-col bg-slate-50 rounded-md px-2 py-1.5 border border-slate-100">
                  <span className="text-indigo-400/80 font-bold uppercase tracking-wider text-[6px] mb-[2px]">Colore</span>
                  {(item.colInt || item.colorName || item.colore) && (
                    <span className="font-bold text-slate-800 text-[10px] leading-tight break-words pr-2">Int. {item.colInt || item.colorName || item.colore}</span>
                  )}
                  <span className="font-bold text-slate-800 text-[10px] leading-tight break-words pr-2">Est. {item.colEst}</span>
                </div>
              ) : (item.colorName || item.colInt || item.colore) && (
                <div className="flex flex-col bg-slate-50 rounded-md px-2 py-1.5 border border-slate-100">
                  <span className="text-indigo-400/80 font-bold uppercase tracking-wider text-[6px] mb-[2px]">Colore</span>
                  <span className="font-bold text-slate-800 text-[10px] leading-tight break-words pr-2">{item.colInt || item.colorName || item.colore}</span>
                </div>
              )}

              {/* Il colore degli accessori si sceglieva nel modulo ma nel PDF
                  finiva solo nel disegno, dove "Argento" e' lo stesso grigio
                  del campo vuoto: il cliente non lo leggeva da nessuna parte. */}
              {String(item.accessori || '').trim() && (
                <div className="flex flex-col bg-slate-50 rounded-md px-2 py-1.5 border border-slate-100">
                  <span className="text-indigo-400/80 font-bold uppercase tracking-wider text-[6px] mb-[2px]">Accessori</span>
                  <span className="font-bold text-slate-800 text-[10px] leading-tight break-words pr-2">{String(item.accessori).trim()}</span>
                </div>
              )}

              {item.vetro && (
                <div className="flex flex-col bg-slate-50 rounded-md px-2 py-1.5 border border-slate-100">
                  <span className="text-indigo-400/80 font-bold uppercase tracking-wider text-[6px] mb-[2px]">Vetro</span>
                  <span className="font-bold text-slate-800 text-[10px] leading-tight pr-2 break-words">{item.vetro}</span>
                </div>
              )}
              
              {item.trasmittanza && (
                <div className="flex flex-col bg-slate-50 rounded-md px-2 py-1.5 border border-slate-100">
                  <span className="text-indigo-400/80 font-bold uppercase tracking-wider text-[6px] mb-[2px]">Trasmittanza Uw</span>
                  <span className="font-bold text-slate-800 text-[10px] leading-tight">{item.trasmittanza}</span>
                </div>
              )}

              <div className="flex flex-col bg-slate-50 rounded-md px-2 py-1.5 border border-slate-100">
                <span className="text-indigo-400/80 font-bold uppercase tracking-wider text-[6px] mb-[2px]">Sup. / Perimetro</span>
                <span className="font-bold text-slate-800 text-[10px] leading-tight">{superficie.replace('.', ',')} m² / {perimetro.replace('.', ',')} m</span>
              </div>
            </div>

            {rigaNoteArticolo(noteDi(item))}
          </div>
        </div>

        <div className="w-20 text-right px-2 text-sm text-gray-600 pt-1">{formatCurrency(item.unitPrice)}</div>
        <div className="w-12 text-center px-2 text-sm text-gray-600 pt-1">{item.quantity}</div>
        <div className="w-24 text-right font-bold text-[15px] text-gray-900 pr-2 pt-1">{formatCurrency(totale)}</div>
      </div>
    );
  };

  const rigaNote = (testo, i) => (
    <p key={i} className="text-[11px] text-slate-800 leading-relaxed whitespace-pre-wrap">
      {testo === '' ? ' ' : testo}
    </p>
  );

  const renderNote = (righe = righeNote, continua = false) => (
    righe.length ? (
      <div className="mt-8 break-inside-avoid bg-amber-50/60 border border-amber-200 rounded-2xl px-5 py-4">
        <h4 className="font-extrabold text-[11px] text-amber-900 uppercase tracking-widest mb-2">
          Note{continua ? ' (segue)' : ''}
        </h4>
        {righe.map(rigaNote)}
      </div>
    ) : null
  );

  const renderAbaco = () => (
    <div className="mt-5 flex justify-between items-stretch abaco-container break-inside-avoid gap-4">
      <div className="w-1/3 bg-slate-50 px-4 py-3 rounded-xl border border-slate-200 shadow-sm relative overflow-hidden">
        <div className="absolute top-0 left-0 w-1.5 h-full bg-slate-400"></div>
        <h4 className="font-extrabold text-[10px] text-slate-800 uppercase tracking-widest mb-2 border-b border-slate-200 pb-2 pl-2">Riepilogo Misure</h4>
        <div className="space-y-1.5 text-[11px] pl-2">
          {diviso && mqPerTipo.length > 0 ? mqPerTipo.map((t) => (
            <div key={t.chiave} className="flex justify-between items-center">
              <span className="text-slate-500 font-medium tracking-wide">Quadratura {t.nome.toLowerCase()}</span>
              <span className="font-bold text-slate-800 bg-white px-2 py-0.5 rounded shadow-sm border border-slate-100">{t.mq.toFixed(2).replace('.', ',')} m²</span>
            </div>
          )) : (
            <div className="flex justify-between items-center">
              <span className="text-slate-500 font-medium tracking-wide">Quadratura Totale</span>
              <span className="font-bold text-slate-800 bg-white px-2 py-0.5 rounded shadow-sm border border-slate-100">{totalQuadratura.toFixed(2).replace('.', ',')} m²</span>
            </div>
          )}
          <div className="flex justify-between items-center">
            <span className="text-slate-500 font-medium tracking-wide">Perimetro Totale</span>
            <span className="font-bold text-slate-800 bg-white px-2 py-0.5 rounded shadow-sm border border-slate-100">{totalPerimetro.toFixed(2).replace('.', ',')} m</span>
          </div>
        </div>
      </div>

      <div className="flex-1 px-5 py-3.5 bg-white rounded-xl border border-slate-200 shadow-md relative overflow-hidden">
        <div className="absolute top-0 left-0 w-1.5 h-full bg-indigo-600"></div>
        <div className="space-y-1.5 pl-2">
          {diviso && perTipo.map((t) => (
            <div key={t.chiave} className="flex justify-between items-center text-sm">
              <span className="text-slate-500 font-medium tracking-wide">Imponibile {t.nome.toLowerCase()}</span>
              <span className="font-semibold text-slate-900">{formatCurrency(t.imponibile)}</span>
            </div>
          ))}
          <div className={`flex justify-between items-center text-sm ${diviso ? 'border-t border-slate-100 pt-1.5' : ''}`}>
            <span className="text-slate-500 font-medium tracking-wide">{diviso ? 'Totale imponibile' : 'Totale Articoli'}</span>
            <span className="font-semibold text-slate-900">{formatCurrency(imponibile)}</span>
          </div>
          {scontoAmount > 0 && (
            <div className="flex justify-between items-center text-sm bg-emerald-50 text-emerald-700 -mx-5 px-5 py-1.5 border-y border-emerald-100/50">
              <span className="font-bold tracking-wide">Sconto applicato ({discountPercent}%)</span>
              <span className="font-bold text-emerald-800">- {formatCurrency(scontoAmount)}</span>
            </div>
          )}
          {/* Senza sconto l'imponibile scontato e' lo stesso numero di sopra:
              ripeterlo fa solo pensare che ci sia uno sconto. */}
          {scontoAmount > 0 && (
            <div className="flex justify-between items-center text-sm">
              <span className="text-slate-500 font-medium tracking-wide">Imponibile Scontato</span>
              <span className="font-bold text-slate-900">{formatCurrency(imponibileScontato)}</span>
            </div>
          )}
          {ivaNascosta ? (
            <div className="pb-2.5 border-b border-slate-100" />
          ) : (
            <div className="flex justify-between items-center text-sm pb-2.5 border-b border-slate-100">
              <span className="text-slate-500 font-medium tracking-wide">I.V.A. ({iva || 10}%)</span>
              <span className="font-semibold text-slate-900">{formatCurrency(ivaAmount)}</span>
            </div>
          )}
          <div className="flex justify-between items-center pt-2">
            <span className="font-black text-[14px] text-slate-900 uppercase tracking-widest">{etichettaTotale}</span>
            <span className="font-black text-lg text-blue-700">{formatCurrency(totaleIvato)}</span>
          </div>
        </div>
      </div>
    </div>
  );

  // ── Pezzi della pagina di riepilogo ────────────────────────────────────
  // Stanno in funzioni perche' vengono disegnati due volte: una nello
  // scaffold invisibile, per misurarne l'altezza vera, e una nelle pagine.

  const renderRecapHeaderFirst = () => (
    <div className="flex justify-between items-start mb-10 pb-6 border-b border-gray-200">
      <div className="flex flex-col gap-4 max-w-[50%]">
        <div className="h-16 relative flex items-center justify-start">
          {userSettings?.logo_base64 ? (
            <img src={userSettings.logo_base64} alt="Company Logo" className="max-h-full object-contain" />
          ) : (
            <div className="h-12 px-4 bg-blue-600 rounded flex items-center justify-center text-white font-bold text-xl tracking-wider">
              {userSettings?.company_name ? userSettings.company_name.toUpperCase() : 'SERRADESK'}
            </div>
          )}
        </div>
        <div className="text-[10px] space-y-[2px] text-gray-500">
          {/* Indirizzo e partita IVA si stampano solo se ci sono: dal primo
              ingresso si chiede solo il nome dell'azienda, e "non impostato"
              in testa a un preventivo lo legge il cliente. */}
          <h1 className="text-xs font-bold text-gray-800 uppercase mb-1">{userSettings?.company_name || 'Azienda Non Impostata'}</h1>
          {userSettings?.referente && <p className="text-[11px] font-semibold text-gray-700 -mt-0.5 mb-1">{userSettings.referente}</p>}
          {userSettings?.address && <p>{userSettings.address}</p>}
          {userSettings?.vat_number && <p>P.IVA / C.F. {userSettings.vat_number}</p>}
        </div>
      </div>

      <div className="text-right flex flex-col items-end max-w-[45%]">
        <div className="bg-gray-50 border border-gray-200 px-6 py-4 rounded-xl text-left w-full">
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">Spett.le Cliente</p>
          <h2 className="text-base font-black text-gray-900 mb-1">{clientName || 'Cliente Non Specificato'}</h2>
        </div>
        <div className="mt-4 text-[10px] text-gray-500">
          <p>Documento: <span className="font-bold text-gray-900">Riepilogo Preventivo</span></p>
          {rigaNumero}
          {rigaRiferimento}
          <p>Data: <span className="font-bold text-gray-900">{new Date().toLocaleDateString('it-IT')}</span></p>
        </div>
      </div>
    </div>
  );

  const renderRecapHeaderCont = () => (
    <div className="flex justify-between items-center mb-6 pb-4 border-b border-gray-200">
      <h1 className="text-sm font-bold text-gray-800 uppercase tracking-wider">{userSettings?.company_name || 'SERRADESK'}</h1>
      <p className="text-[10px] text-gray-500 font-medium">Riepilogo Preventivo - Spett.le {clientName || 'Cliente Non Specificato'}</p>
    </div>
  );

  const renderRecapTitolo = () => (
    <div className="mb-4">
      <h2 className="text-xl font-extrabold text-indigo-900 uppercase tracking-wider">Riepilogo Articoli</h2>
      <p className="text-xs text-gray-500 mt-1">Il dettaglio tecnico di ogni singolo articolo si trova nelle pagine seguenti.</p>
    </div>
  );

  const renderRecapTestata = () => (
    <div className="flex bg-slate-800 text-white shadow-sm border border-slate-700 py-3 px-2 text-[10px] font-bold uppercase tracking-wider items-center rounded-lg mb-2">
      <div className="w-8 text-center shrink-0 text-slate-300">Nº</div>
      <div className="flex-1 px-3 text-slate-200">Descrizione</div>
      <div className="w-24 text-center shrink-0 text-slate-300">Misure (mm)</div>
      <div className="w-20 text-center shrink-0 text-slate-300">Q.TÀ</div>
      <div className="w-24 text-right pr-2 shrink-0 text-indigo-300">TOTALE</div>
    </div>
  );

  const renderRecapRow = (item, globalIndex) => {
    const recapTitle = item.type === 'custom'
      ? (item.titolo || String(item.customDescription || '').split('\n')[0])
      : (titoloArticolo(item) || 'Complemento');
    const recapMisure = item.width && item.height ? `${item.width} x ${item.height}` : '—';
    const recapTotale = (item.unitPrice || 0) * (item.quantity || 1);
    return (
      <div className="flex border-b border-gray-200 py-3 break-inside-avoid items-center px-2 text-xs leading-normal">
        <div className="w-8 text-center shrink-0 text-gray-400 font-bold">{globalIndex + 1}</div>
        <div className="flex-1 px-3 font-semibold text-gray-800">{recapTitle}</div>
        <div className="w-24 text-center shrink-0 text-gray-500 font-mono">{recapMisure}</div>
        <div className="w-20 text-center shrink-0 text-gray-500">{formatQta(item.quantity || 1)}{item.unita ? ` ${item.unita}` : ''}</div>
        <div className="w-24 text-right pr-2 shrink-0 font-bold text-gray-900">{formatCurrency(recapTotale)}</div>
      </div>
    );
  };

  // Totali in fascia orizzontale invece che in colonna: lo stesso contenuto
  // in un terzo dell'altezza. Il riquadro alto costringeva a una pagina in
  // piu' (e spesso con dentro solo lui) appena il riepilogo passava gli otto
  // articoli.
  const renderRecapTotali = () => (
    <div className="mt-4 flex items-stretch gap-4 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden relative">
      <div className="absolute top-0 left-0 w-1.5 h-full bg-indigo-600"></div>
      <div className="flex-1 grid grid-cols-2 gap-x-6 gap-y-1 py-3 pl-5 pr-2 text-[11px]">
        {diviso && perTipo.map((t) => (
          <div key={t.chiave} className="flex justify-between items-baseline">
            <span className="text-slate-500 font-medium">Imponibile {t.nome.toLowerCase()}</span>
            <span className="font-semibold text-slate-900">{formatCurrency(t.imponibile)}</span>
          </div>
        ))}
        {diviso && perTipo.length % 2 === 1 && <div />}
        <div className="flex justify-between items-baseline">
          <span className="text-slate-500 font-medium">{diviso ? 'Totale imponibile' : 'Totale Articoli'}</span>
          <span className="font-semibold text-slate-900">{formatCurrency(imponibile)}</span>
        </div>
        {scontoAmount > 0 && (
          <>
            <div className="flex justify-between items-baseline text-emerald-700">
              <span className="font-bold">Sconto ({discountPercent}%)</span>
              <span className="font-bold">- {formatCurrency(scontoAmount)}</span>
            </div>
            <div className="flex justify-between items-baseline">
              <span className="text-slate-500 font-medium">Imponibile Scontato</span>
              <span className="font-bold text-slate-900">{formatCurrency(imponibileScontato)}</span>
            </div>
          </>
        )}
        {!ivaNascosta && (
          <div className="flex justify-between items-baseline">
            <span className="text-slate-500 font-medium">I.V.A. ({iva || 10}%)</span>
            <span className="font-semibold text-slate-900">{formatCurrency(ivaAmount)}</span>
          </div>
        )}
      </div>
      <div className="shrink-0 bg-slate-50 border-l border-slate-200 px-5 py-3 flex flex-col justify-center items-end">
        <span className="font-black text-[9px] text-slate-500 uppercase tracking-widest">{etichettaTotale}</span>
        <span className="font-black text-xl text-blue-700 leading-tight">{formatCurrency(totaleIvato)}</span>
      </div>
    </div>
  );

  const abacoNeedsNewPage = (() => {
    if (pages.length === 0) return false;
    const lastPage = pages[pages.length - 1];
    if (!measured) {
      // Stessa stima prudente di ripiego usata per getPagesEstimate.
      let weight = 0;
      lastPage.items.forEach(item => {
        let w = 0.35;
        if (item.type === 'complemento') w = 0.2;
        else if (item.type === 'custom') w = 0.15 + (Math.floor((item.customDescription || '').length / 100) * 0.05);
        weight += w;
      });
      return weight > 1.0;
    }
    const available = PAGE_CONTENT_PX - lastPage.headerH - measured.tableHeaderH - measured.footerH;
    return (lastPage.usedH + measured.abacoH) > available;
  })();

  // Quando la chiusura va su una pagina sua, nota e totali insieme possono
  // non starci: la pagina ha altezza fissa e taglia quello che avanza, e
  // quello che avanza e' proprio il TOTALE DA PAGARE. In quel caso la nota
  // prende una pagina per se'.
  const spazioPaginaChiusura = PAGE_CONTENT_PX - (measured?.chiusuraHeaderH || measured?.headerContH || 0) - (measured?.footerH || 0);
  const noteSuPaginaPropria = !!(
    abacoNeedsNewPage && noteScritte && measured
    && (measured.noteH + measured.abacoH) > spazioPaginaChiusura
  );

  // Se la nota non sta neanche in una pagina da sola, si spezza per righe:
  // il riquadro si ripete a ogni foglio con "Note (segue)". Senza questo il
  // testo oltre il fondo pagina sparirebbe, e nessuno se ne accorgerebbe.
  const paginateNote = () => {
    if (!noteSuPaginaPropria) return [];
    const altezze = measured?.noteRowHeights || [];
    // Quanto pesa il riquadro senza testo: titolo, margini e riempimento.
    const cornice = Math.max(0, (measured?.noteH || 0) - altezze.reduce((s, h) => s + h, 0));
    const disponibile = spazioPaginaChiusura - cornice;
    const pagine = [];
    let corrente = [];
    let usato = 0;
    righeNote.forEach((testo, i) => {
      const h = altezze[i] || 0;
      if (corrente.length && usato + h > disponibile) {
        pagine.push(corrente);
        corrente = [];
        usato = 0;
      }
      corrente.push(testo);
      usato += h;
    });
    if (corrente.length) pagine.push(corrente);
    return pagine.length ? pagine : [righeNote];
  };

  const paginePerNote = paginateNote();
  const paginePost = (abacoNeedsNewPage ? 1 : 0) + paginePerNote.length;
  const totalePagine = pages.length + paginePost + recapPageCount;

  const hasPulsar = actualItems.some(item => 
    JSON.stringify(item).toLowerCase().includes('pulsar')
  );
  
  const showPulsarPage = typeof userEmail === 'string' && userEmail.trim().toLowerCase() === 'domenicopanico0303@gmail.com' && hasPulsar;

  return (
    <div className="w-full bg-white text-black font-sans text-sm flex flex-col items-center">
      {showPulsarPage && <PulsarPreviewPage userSettings={userSettings} />}

      {/* Scaffold di misurazione: stessa larghezza/markup delle pagine
          reali, ma invisibile e fuori dal flusso. Serve solo a leggere
          le altezze vere via ref (vedi useLayoutEffect sopra) prima di
          decidere come impaginare. */}
      <div style={{ position: 'absolute', visibility: 'hidden', pointerEvents: 'none', top: 0, left: 0, width: '186mm', zIndex: -1 }} aria-hidden="true">
        <div ref={headerFirstRef} className="flex justify-between items-start mb-10 pb-6 border-b border-gray-200">
          <div className="flex flex-col gap-4 max-w-[50%]">
            <div className="h-16 relative flex items-center justify-start">
                {userSettings?.logo_base64 ? (
                  <img src={userSettings.logo_base64} alt="Company Logo" className="max-h-full object-contain" />
                ) : (
                  <div className="h-12 px-4 bg-blue-600 rounded flex items-center justify-center text-white font-bold text-xl tracking-wider">
                    {userSettings?.company_name ? userSettings.company_name.toUpperCase() : 'SERRADESK'}
                  </div>
                )}
            </div>
            <div className={`text-[10px] space-y-[2px] ${isClientePuntoAlluminio(userEmail) ? 'text-gray-800 font-bold' : 'text-gray-500'}`}>
              <h1 className="text-xs font-bold text-gray-800 uppercase mb-1">
                {isClientePuntoAlluminio(userEmail) && userSettings?.company_name?.toLowerCase().includes('inverno') ? 'PUNTO ALLUMINIO' : (userSettings?.company_name || 'Azienda Non Impostata')}
              </h1>
              {userSettings?.referente && <p className="text-[11px] font-semibold text-gray-700 -mt-0.5 mb-1">{userSettings.referente}</p>}
              {userSettings?.address && <p>{userSettings.address}</p>}
              {userSettings?.legal_address && <p>Sede Legale: {userSettings.legal_address}</p>}
              {userSettings?.vat_number && <p>P.IVA / C.F. {userSettings.vat_number}</p>}
              <p className="pt-1">
                {userSettings?.phone && <span className="mr-3">T: {userSettings.phone}</span>}
                {userSettings?.email && <span>E: {userSettings.email}</span>}
              </p>
              {userSettings?.website && <p className="text-blue-600">{userSettings.website}</p>}
            </div>
          </div>
          <div className="text-right flex flex-col items-end max-w-[45%]">
            <div className="bg-gray-50 border border-gray-200 px-6 py-4 rounded-xl text-left w-full">
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">Spett.le Cliente</p>
              <h2 className="text-base font-black text-gray-900 mb-1">{clientName || 'Cliente Non Specificato'}</h2>
              <div className="text-xs font-bold text-gray-800 space-y-[2px]">
                {cData.address && <p>{cData.address}</p>}
                {cData.vat && <p>P.IVA/CF: {cData.vat}</p>}
                {cData.phone && <p>Tel: {cData.phone}</p>}
                {cData.email && <p>Email: {cData.email}</p>}
              </div>
            </div>
            <div className="mt-4 text-[10px] text-gray-500">
              <p>Documento: <span className="font-bold text-gray-900">Preventivo Commerciale</span></p>
              {rigaNumero}
              {rigaRiferimento}
              <p>Data: <span className="font-bold text-gray-900">{new Date().toLocaleDateString('it-IT')}</span></p>
            </div>
          </div>
        </div>

        <div ref={headerContRef} className="flex justify-between items-center mb-6 pb-4 border-b border-gray-200">
          <h1 className="text-sm font-bold text-gray-800 uppercase tracking-wider">{userSettings?.company_name || 'SERRADESK'}</h1>
          <p className="text-[10px] text-gray-500 font-medium">Preventivo Commerciale - Spett.le {clientName || 'Cliente Non Specificato'}</p>
        </div>

        <div ref={tableHeaderRef} className="flex bg-slate-800 text-white shadow-sm border border-slate-700 py-3 px-2 text-[10px] font-bold uppercase tracking-wider items-center rounded-lg mt-4 mb-2">
          <div className="w-8 text-center shrink-0 text-slate-300">Nº</div>
          <div className="flex-1 px-2 flex items-center gap-4">
            <div className="w-[160px] shrink-0 text-center text-[9px] text-slate-400">DISEGNO TECNICO</div>
            <div className="flex-1 pr-2 text-slate-200 leading-tight">DESCRIZIONE ARTICOLO E SPECIFICHE</div>
          </div>
          <div className="w-20 text-right px-2 shrink-0 text-slate-300">PREZZO</div>
          <div className="w-12 text-center px-2 shrink-0 text-slate-300">Q.TÀ</div>
          <div className="w-24 text-right pr-2 shrink-0 text-indigo-300">TOTALE</div>
        </div>

        <div className="flex flex-col">
          {actualItems.map((item, i) => (
            <div key={`measure-${i}`} ref={el => { itemRowRefs.current[i] = el; }}>
              {renderItemRow(item, i)}
            </div>
          ))}
        </div>

        {/* L'intestazione delle pagine di chiusura si misura dentro un
            flow-root, che tiene dentro anche il margine inferiore: contarla
            senza faceva sforare la pagina di 24px. */}
        <div ref={chiusuraHeaderRef} className="flow-root">
          <div className="flex justify-between items-center mb-6 pb-4 border-b border-gray-200">
            <h1 className="text-sm font-bold text-gray-800 uppercase tracking-wider">{userSettings?.company_name || 'SERRADESK'}</h1>
            <p className="text-[10px] text-gray-500 font-medium">Preventivo Commerciale - Spett.le {clientName || 'Cliente Non Specificato'}</p>
          </div>
        </div>

        <div ref={abacoRef} className="flow-root">
          {/* Il riquadro si misura com'e' davvero nella pagina, con le righe
              dentro: misurandole fuori erano larghe 186mm invece dei 186 meno
              il riempimento, e su sessanta righe l'errore diventava un
              sforamento. */}
          <div ref={noteRef} className="flow-root">
            {righeNote.length ? (
              <div className="mt-8 bg-amber-50/60 border border-amber-200 rounded-2xl px-5 py-4">
                <h4 className="font-extrabold text-[11px] text-amber-900 uppercase tracking-widest mb-2">Note</h4>
                {righeNote.map((testo, i) => (
                  <div key={`misura-nota-${i}`} ref={el => { noteRowRefs.current[i] = el; }}>
                    {rigaNote(testo, i)}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
          {renderAbaco()}
        </div>

        {/* Pezzi del riepilogo, misurati con gli stessi margini che avranno
            nella pagina: flow-root li contiene invece di lasciarli collassare. */}
        {includeRecap && (
          <>
            <div ref={recapHeaderFirstRef} className="flow-root">{renderRecapHeaderFirst()}</div>
            <div ref={recapHeaderContRef} className="flow-root">{renderRecapHeaderCont()}</div>
            <div ref={recapTitoloRef} className="flow-root">{renderRecapTitolo()}</div>
            <div ref={recapTestataRef} className="flow-root">{renderRecapTestata()}</div>
            <div ref={recapTotaliRef} className="flow-root">{renderRecapTotali()}</div>
            <div ref={recapFooterRef} className="pt-4 border-t border-gray-200 flex justify-between items-end text-[8px] text-gray-400">
              <div className="max-w-[70%]"><p>Generato tramite piattaforma cloud SerraDesk.it</p></div>
              <div className="text-right"><p>Pagina 1 di 1</p></div>
            </div>
            <div className="flex flex-col">
              {actualItems.map((item, i) => (
                <div key={`measure-recap-${i}`} ref={el => { recapRowRefs.current[i] = el; }}>
                  {renderRecapRow(item, i)}
                </div>
              ))}
            </div>
          </>
        )}

        <div ref={footerRef} className="pt-4 border-t border-gray-200 flex justify-between items-end text-[8px] text-gray-400">
          <div className="max-w-[70%]">
            <p className="mb-1"><strong>Validità dell'offerta:</strong> Il presente preventivo ha validità 15 giorni dalla data di emissione. Oltre tale termine, i prezzi potrebbero subire variazioni.</p>
            {(!userEmail?.includes('dfcostruzioni.ufficio') && !userEmail?.includes('dfcostruzionisrl.ufficio')) && (
              <p>Generato tramite piattaforma cloud SerraDesk.it</p>
            )}
          </div>
          <div className="text-right">
            <p>Pagina 1 di 1</p>
          </div>
        </div>
      </div>

      {recapPages.map((rp, rpIndex) => (
        <div key={`recap-page-${rpIndex}`} className="bg-white relative shadow-sm" style={{
            width: '210mm',
            height: '296mm',
            overflow: 'hidden',
            padding: '12mm',
            boxSizing: 'border-box',
            pageBreakAfter: 'always',
            display: 'flex',
            flexDirection: 'column'
          }}>
          {rp.isFirst ? renderRecapHeaderFirst() : renderRecapHeaderCont()}

          {rp.isFirst && renderRecapTitolo()}

          {rp.items.length > 0 && (
            <div>
              {renderRecapTestata()}
              {rp.items.map((item, itemIndex) => {
                const globalIndex = recapPages.slice(0, rpIndex).reduce((acc, p) => acc + p.items.length, 0) + itemIndex;
                return (
                  <React.Fragment key={`recap-row-${globalIndex}`}>
                    {renderRecapRow(item, globalIndex)}
                  </React.Fragment>
                );
              })}
            </div>
          )}

          {rp.showTotals && renderRecapTotali()}

          <div className="mt-auto pt-4 border-t border-gray-200 flex justify-between items-end text-[8px] text-gray-400">
            <div className="max-w-[70%]">
              {(!userEmail?.includes('dfcostruzioni.ufficio') && !userEmail?.includes('dfcostruzionisrl.ufficio')) && (
                <p>Generato tramite piattaforma cloud SerraDesk.it</p>
              )}
            </div>
            <div className="text-right">
              <p>Pagina {rpIndex + 1} di {totalePagine}</p>
            </div>
          </div>
        </div>
      ))}

      {pages.map((page, pageIndex) => {
        return (
          <div key={`page-${pageIndex}`} className="bg-white relative shadow-sm" style={{ 
              width: '210mm', 
              height: '296mm',
              overflow: 'hidden',
              padding: '12mm', 
              boxSizing: 'border-box', 
              pageBreakAfter: 'always',
              display: 'flex',
              flexDirection: 'column'
            }}>
            
            {/* Header Rendering Moderno */}
            {page.isFirst ? (
              <div className="flex justify-between items-start mb-10 pb-6 border-b border-gray-200">
                <div className="flex flex-col gap-4 max-w-[50%]">
                  <div className="h-16 relative flex items-center justify-start">
                      {userSettings?.logo_base64 ? (
                        <img src={userSettings.logo_base64} alt="Company Logo" className="max-h-full object-contain" />
                      ) : (
                        <div className="h-12 px-4 bg-blue-600 rounded flex items-center justify-center text-white font-bold text-xl tracking-wider">
                          {userSettings?.company_name ? userSettings.company_name.toUpperCase() : 'SERRADESK'}
                        </div>
                      )}
                  </div>
                  <div className={`text-[10px] space-y-[2px] ${isClientePuntoAlluminio(userEmail) ? 'text-gray-800 font-bold' : 'text-gray-500'}`}>
                    <h1 className="text-xs font-bold text-gray-800 uppercase mb-1">
                      {isClientePuntoAlluminio(userEmail) && userSettings?.company_name?.toLowerCase().includes('inverno') ? 'PUNTO ALLUMINIO' : (userSettings?.company_name || 'Azienda Non Impostata')}
                    </h1>
                    {userSettings?.referente && <p className="text-[11px] font-semibold text-gray-700 -mt-0.5 mb-1">{userSettings.referente}</p>}
                    {userSettings?.address && <p>{userSettings.address}</p>}
                    {userSettings?.legal_address && <p>Sede Legale: {userSettings.legal_address}</p>}
                    {userSettings?.vat_number && <p>P.IVA / C.F. {userSettings.vat_number}</p>}
                    <p className="pt-1">
                      {userSettings?.phone && <span className="mr-3">T: {userSettings.phone}</span>}
                      {userSettings?.email && <span>E: {userSettings.email}</span>}
                    </p>
                    {userSettings?.website && <p className="text-blue-600">{userSettings.website}</p>}
                  </div>
                </div>

                <div className="text-right flex flex-col items-end max-w-[45%]">
                  <div className="bg-gray-50 border border-gray-200 px-6 py-4 rounded-xl text-left w-full">
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">Spett.le Cliente</p>
                    <h2 className="text-base font-black text-gray-900 mb-1">{clientName || 'Cliente Non Specificato'}</h2>
                    <div className="text-xs font-bold text-gray-800 space-y-[2px]">
                      {cData.address && <p>{cData.address}</p>}
                      {cData.vat && <p>P.IVA/CF: {cData.vat}</p>}
                      {cData.phone && <p>Tel: {cData.phone}</p>}
                      {cData.email && <p>Email: {cData.email}</p>}
                    </div>
                  </div>
                  <div className="mt-4 text-[10px] text-gray-500">
                    <p>Documento: <span className="font-bold text-gray-900">Preventivo Commerciale</span></p>
                    {rigaNumero}
                    {rigaRiferimento}
                    <p>Data: <span className="font-bold text-gray-900">{new Date().toLocaleDateString('it-IT')}</span></p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex justify-between items-center mb-6 pb-4 border-b border-gray-200">
                <h1 className="text-sm font-bold text-gray-800 uppercase tracking-wider">{userSettings?.company_name || 'SERRADESK'}</h1>
                <p className="text-[10px] text-gray-500 font-medium">Preventivo Commerciale - Spett.le {clientName || 'Cliente Non Specificato'}</p>
              </div>
            )}

            {/* Main Content Area */}
            <div className="flex-1">
              {/* Table Header - Always render */}
              <div className="flex bg-slate-800 text-white shadow-sm border border-slate-700 py-3 px-2 text-[10px] font-bold uppercase tracking-wider items-center rounded-lg mt-4 mb-2">
                <div className="w-8 text-center shrink-0 text-slate-300">Nº</div>
                <div className="flex-1 px-2 flex items-center gap-4">
                  <div className="w-[160px] shrink-0 text-center text-[9px] text-slate-400">DISEGNO TECNICO</div>
                  <div className="flex-1 pr-2 text-slate-200 leading-tight">DESCRIZIONE ARTICOLO E SPECIFICHE</div>
                </div>
                <div className="w-20 text-right px-2 shrink-0 text-slate-300">PREZZO</div>
                <div className="w-12 text-center px-2 shrink-0 text-slate-300">Q.TÀ</div>
                <div className="w-24 text-right pr-2 shrink-0 text-indigo-300">TOTALE</div>
              </div>

              {/* Items */}
              <div className="flex flex-col">
                {page.items.map((item, itemIndex) => renderItemRow(item, itemIndex))}
              </div>

              {/* Render Abaco se c'è spazio sufficiente */}
              {pageIndex === pages.length - 1 && !abacoNeedsNewPage && <>{renderNote()}{renderAbaco()}</>}
            </div>

            {/* Footer Globale */}
            <div className="mt-auto pt-4 border-t border-gray-200 flex justify-between items-end text-[8px] text-gray-400">
              <div className="max-w-[70%]">
                <p className="mb-1"><strong>Validità dell'offerta:</strong> Il presente preventivo ha validità 15 giorni dalla data di emissione. Oltre tale termine, i prezzi potrebbero subire variazioni.</p>
                {(!userEmail?.includes('dfcostruzioni.ufficio') && !userEmail?.includes('dfcostruzionisrl.ufficio')) && (
                  <p>Generato tramite piattaforma cloud SerraDesk.it</p>
                )}
              </div>
              <div className="text-right">
                <p>Pagina {pageIndex + 1 + recapPageCount} di {totalePagine}</p>
              </div>
            </div>
          </div>
        );
      })}

      {/* Render Abaco su nuova pagina se necessario */}
      {paginePerNote.map((righe, iNota) => (
        <div key={`pagina-note-${iNota}`} className="bg-white relative shadow-sm" style={{
            width: '210mm',
            height: '296mm',
            overflow: 'hidden',
            padding: '12mm',
            boxSizing: 'border-box',
            pageBreakAfter: 'always',
            display: 'flex',
            flexDirection: 'column'
          }}>
          <div className="flex justify-between items-center mb-6 pb-4 border-b border-gray-200">
            <h1 className="text-sm font-bold text-gray-800 uppercase tracking-wider">{userSettings?.company_name || 'SERRADESK'}</h1>
            <p className="text-[10px] text-gray-500 font-medium">Preventivo Commerciale - Spett.le {clientName || 'Cliente Non Specificato'}</p>
          </div>

          <div className="flex-1">{renderNote(righe, iNota > 0)}</div>

          <div className="mt-auto pt-4 border-t border-gray-200 flex justify-between items-end text-[8px] text-gray-400">
            <div className="max-w-[70%]">
              <p className="mb-1"><strong>Validità dell&#39;offerta:</strong> Il presente preventivo ha validità 15 giorni dalla data di emissione. Oltre tale termine, i prezzi potrebbero subire variazioni.</p>
              {(!userEmail?.includes('dfcostruzioni.ufficio') && !userEmail?.includes('dfcostruzionisrl.ufficio')) && (
                <p>Generato tramite piattaforma cloud SerraDesk.it</p>
              )}
            </div>
            <div className="text-right">
              <p>Pagina {pages.length + 1 + recapPageCount + iNota} di {totalePagine}</p>
            </div>
          </div>
        </div>
      ))}

      {abacoNeedsNewPage && (
        <div className="bg-white relative shadow-sm" style={{
            width: '210mm',
            height: '296mm',
            overflow: 'hidden',
            padding: '12mm', 
            boxSizing: 'border-box', 
            pageBreakAfter: 'always',
            display: 'flex',
            flexDirection: 'column'
          }}>
          <div className="flex justify-between items-center mb-6 pb-4 border-b border-gray-200">
            <h1 className="text-sm font-bold text-gray-800 uppercase tracking-wider">{userSettings?.company_name || 'SERRADESK'}</h1>
            <p className="text-[10px] text-gray-500 font-medium">Preventivo Commerciale - Spett.le {clientName || 'Cliente Non Specificato'}</p>
          </div>
          
          <div className="flex-1">
            {!noteSuPaginaPropria && renderNote()}
            {renderAbaco()}
          </div>

          <div className="mt-auto pt-4 border-t border-gray-200 flex justify-between items-end text-[8px] text-gray-400">
            <div className="max-w-[70%]">
              <p className="mb-1"><strong>Validità dell'offerta:</strong> Il presente preventivo ha validità 15 giorni dalla data di emissione. Oltre tale termine, i prezzi potrebbero subire variazioni.</p>
              {(!userEmail?.includes('dfcostruzioni.ufficio') && !userEmail?.includes('dfcostruzionisrl.ufficio')) && (
                <p>Generato tramite piattaforma cloud SerraDesk.it</p>
              )}
            </div>
            <div className="text-right">
              <p>Pagina {pages.length + 1 + recapPageCount + paginePerNote.length} di {totalePagine}</p>
            </div>
          </div>
        </div>
      )}

      {/* Render Allegati Fotografici se presenti */}
      {(() => {
        const customImages = items.filter(i => i.customImage);
        if (customImages.length === 0) return null;
        
        const photoPages = [];
        for (let i = 0; i < customImages.length; i += 4) {
          photoPages.push(customImages.slice(i, i + 4));
        }

        return photoPages.map((photoPageItems, pIndex) => {
          return (
            <div key={`photo-page-${pIndex}`} className="bg-white relative shadow-sm break-before-page" style={{ 
                width: '210mm', 
                height: '296mm',
                overflow: 'hidden',
                padding: '12mm', 
                boxSizing: 'border-box', 
                pageBreakBefore: 'always',
                display: 'flex',
                flexDirection: 'column'
              }}>
              <div className="flex justify-between items-center mb-6 pb-4 border-b border-gray-200">
                <h1 className="text-sm font-bold text-gray-800 uppercase tracking-wider">{userSettings?.company_name || 'SERRADESK'}</h1>
                <p className="text-[10px] text-gray-500 font-medium">Allegati Fotografici - Spett.le {clientName || 'Cliente Non Specificato'}</p>
              </div>

              <div className="mb-4">
                <h2 className="text-xl font-extrabold text-indigo-900 uppercase tracking-wider">Allegati Fotografici</h2>
                <p className="text-xs text-gray-500 mt-1">Immagini reali degli articoli configurati nel preventivo.</p>
              </div>
              
              <div className="grid grid-cols-2 gap-6 mt-4 content-start">
                {photoPageItems.map((item, iIndex) => {
                  const mainTitle = titoloArticolo(item);
                  return (
                    <div key={iIndex} className="flex flex-col border border-gray-200 rounded-xl p-4 shadow-sm bg-gray-50/50 break-inside-avoid">
                      <div className="flex items-center gap-2 mb-3">
                        <div className="w-6 h-6 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                          {item.id}
                        </div>
                        <div>
                          <h3 className="font-bold text-gray-900 text-xs uppercase leading-tight">{mainTitle}</h3>
                          {sottotitoloArticolo(item.description3) && <p className="text-[9px] text-gray-500 uppercase">{sottotitoloArticolo(item.description3)}</p>}
                        </div>
                      </div>
                      <div className="h-[260px] rounded-lg overflow-hidden border border-gray-100 bg-white flex items-center justify-center p-2">
                        <img src={item.customImage} alt={`Foto Articolo ${item.id}`} className="max-w-full max-h-[240px] object-contain" />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-auto pt-4 border-t border-gray-200 flex justify-between items-end text-[8px] text-gray-400">
                <div className="max-w-[70%]">
                  {(!userEmail?.includes('dfcostruzioni.ufficio') && !userEmail?.includes('dfcostruzionisrl.ufficio')) && (
                    <p>Generato tramite piattaforma cloud SerraDesk.it</p>
                  )}
                </div>
              </div>
            </div>
          );
        });
      })()}

    </div>
  );
}
