import React, { useEffect, useRef, useState } from 'react';
import { Helmet } from 'react-helmet';
import { toast } from 'sonner';
import { useParams } from 'react-router-dom';
import { Check, Download, Loader2 } from 'lucide-react';
import QuotePDFTemplate from '../components/QuotePDFTemplate';
import { supabase } from '../lib/supabaseClient';
import { esportaPdfPreventivo, nomeFilePdf } from '../lib/esportaPdfPreventivo';
import { sottotitoloArticolo, titoloArticolo } from '../lib/titoliArticolo';

const euro = (v) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' }).format(Number(v) || 0);
const giorno = (d) => new Date(d).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });

const AVVISI = {
  inesistente: ['Preventivo non trovato', "Controlla di aver aperto l'indirizzo intero, oppure chiedi un nuovo link a chi te l'ha mandato."],
  spento: ['Questo link non è più attivo', "Per vedere il preventivo chiedi un nuovo link a chi te l'ha mandato."],
  aggiornato: ['Il preventivo è stato aggiornato', "Questo link mostrava la versione precedente. Chiedi quello nuovo a chi te l'ha mandato."],
  scaduto: ['Il preventivo è scaduto', "Sono passati i 15 giorni di validità. Chiedi un preventivo aggiornato a chi te l'ha mandato."],
  errore: ['Non riesco ad aprire il preventivo', 'Controlla la connessione e ricarica la pagina.'],
};

// Il foglio e' largo 210 mm: sul telefono si rimpicciolisce per starci tutto.
// Con transform, che non cambia le misure interne su cui si impagina.
function FoglioIntero({ children }) {
  const fuori = useRef(null);
  const dentro = useRef(null);
  const [m, setM] = useState({ scala: 1, altezza: 0 });
  useEffect(() => {
    const misura = () => {
      if (!fuori.current || !dentro.current) return;
      const scala = Math.min(1, fuori.current.clientWidth / dentro.current.offsetWidth);
      setM({ scala, altezza: dentro.current.offsetHeight * scala });
    };
    const oss = new ResizeObserver(misura);
    oss.observe(fuori.current);
    oss.observe(dentro.current);
    return () => oss.disconnect();
  }, []);
  return (
    <div ref={fuori} className="overflow-hidden bg-white border border-gray-200" style={{ height: m.altezza || undefined }}>
      <div ref={dentro} style={{ width: '210mm', lineHeight: 1.5, transform: `scale(${m.scala})`, transformOrigin: 'top left' }}>{children}</div>
    </div>
  );
}

export default function PreventivoClientePage() {
  const { token } = useParams();
  const [dati, setDati] = useState(null);
  const [nome, setNome] = useState('');
  const [errore, setErrore] = useState('');
  const [invio, setInvio] = useState(false);
  const [stampa, setStampa] = useState(false);

  useEffect(() => {
    let vivo = true;
    supabase.rpc('link_preventivo_leggi', { p_token: token }).then(({ data, error }) => {
      if (vivo) setDati(error || !data ? { esito: 'errore' } : data);
    });
    return () => { vivo = false; };
  }, [token]);

  useEffect(() => {
    if (!stampa) return;
    (async () => {
      // Il foglio nascosto deve disegnarsi e misurarsi prima della foto.
      await new Promise((r) => setTimeout(r, 400));
      try {
        const html2pdf = (await import('html2pdf.js')).default;
        const q = dati.copia.quoteData;
        await esportaPdfPreventivo({ html2pdf, element: document.getElementById('pdf-cliente-wrapper'), filename: nomeFilePdf(q.clientName, q.riferimento), idWrapper: 'pdf-cliente-wrapper' });
      } catch (err) {
        console.error('PDF dal link:', err);
        toast.error('Non sono riuscito a creare il PDF. Ricarica la pagina e riprova.');
      } finally {
        setStampa(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stampa]);

  const accetta = async (e) => {
    e.preventDefault();
    if (invio) return;
    if (nome.trim().length < 3) { setErrore('Scrivi nome e cognome.'); return; }
    setErrore('');
    setInvio(true);
    const { data, error } = await supabase.rpc('link_preventivo_accetta', { p_token: token, p_nome: nome.trim() });
    setInvio(false);
    if (error || !data) { setErrore('Conferma non riuscita. Controlla la connessione e riprova.'); return; }
    setDati(data);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const testa = (
    <Helmet>
      <title>Il tuo preventivo</title>
      <meta name="robots" content="noindex, nofollow" />
    </Helmet>
  );

  if (!dati) {
    return <div className="min-h-screen flex items-center justify-center bg-gray-50">{testa}<Loader2 className="animate-spin text-gray-400" size={32} aria-label="Apro il preventivo" /></div>;
  }

  if (dati.esito !== 'valido' && dati.esito !== 'accettato') {
    const [titolo, testo] = AVVISI[dati.esito] || AVVISI.errore;
    return (
      <main className="min-h-screen flex items-center justify-center bg-gray-50 p-6">
        {testa}
        <div className="max-w-sm">
          <h1 className="text-2xl font-bold text-gray-900 mb-2">{titolo}</h1>
          <p className="text-gray-600">{testo}</p>
        </div>
      </main>
    );
  }

  const { quoteData, azienda, account } = dati.copia;
  const ditta = { ...azienda, logo_base64: dati.logo };
  const foglio = { ...quoteData, dataEmissione: dati.creato_il };
  const accettato = dati.esito === 'accettato';
  const totale = quoteData.ivaNascosta ? quoteData.imponibileScontato : quoteData.totalePreventivo;
  const nomeDitta = azienda?.company_name || 'la ditta';
  const numero = quoteData.numeroPreventivo;
  const riga = 'flex justify-between gap-4 text-gray-600';

  return (
    <main className="min-h-screen bg-gray-50 text-gray-900 pb-12">
      {testa}
      <div className="max-w-2xl mx-auto px-4 pt-6 space-y-6">
        <header className="space-y-3">
          {dati.logo
            ? <img src={dati.logo} alt={nomeDitta} className="max-h-16 max-w-[60%] object-contain object-left" />
            : <p className="text-lg font-bold">{azienda?.company_name}</p>}
          <div>
            <h1 className="text-2xl font-bold break-words">Preventivo per {quoteData.clientName}</h1>
            <p className="text-gray-600">
              {numero?.numero ? `N. ${numero.numero}/${numero.anno}, del ` : 'Del '}{giorno(dati.creato_il)}
              {quoteData.riferimento ? <><br />Riferimento: {quoteData.riferimento}</> : null}
            </p>
          </div>
        </header>

        {accettato && (
          <section role="status" className="bg-green-50 border border-green-300 rounded-lg p-4 flex gap-3">
            <Check className="text-green-700 shrink-0 mt-0.5" size={22} />
            <div>
              <p className="font-bold text-green-900">Preventivo accettato</p>
              <p className="text-green-900 text-sm break-words">Da {dati.accettato_nome}, il {giorno(dati.accettato_il)}. {azienda?.company_name || 'La ditta'} vede la conferma nel suo programma.</p>
            </div>
          </section>
        )}

        <section className="bg-white border border-gray-200 rounded-lg px-4">
          <ul className="divide-y divide-gray-200">
            {quoteData.items.map((item, i) => {
              const custom = item.type === 'custom';
              const titolo = custom ? item.titolo || item.customDescription : (item.type === 'complemento' ? item.model || 'Complemento' : titoloArticolo(item));
              const sotto = custom ? (item.titolo ? item.customDescription : '') : sottotitoloArticolo(item.description3 ?? item.description1);
              const nota = String(item.noteArticolo ?? item.rawInput?.noteArticolo ?? '').trim();
              const qta = Number(item.quantity) || 0;
              return (
                <li key={i} className="py-3 flex justify-between gap-4">
                  <div className="min-w-0">
                    <p className="font-semibold break-words whitespace-pre-line">{titolo}</p>
                    <p className="text-sm text-gray-600 break-words whitespace-pre-line">
                      {!custom && item.width && item.height ? `${item.width} × ${item.height} mm` : ''}
                      {sotto ? <>{!custom && item.width ? <br /> : null}{sotto}</> : null}
                    </p>
                    {(qta !== 1 || (custom && item.unita && item.unita !== 'pz')) && <p className="text-sm text-gray-600">{qta.toLocaleString('it-IT')} {(custom && item.unita) || 'pz'} a {euro(item.unitPrice)}</p>}
                    {nota && <p className="text-sm text-gray-800 break-words whitespace-pre-line mt-1">{nota}</p>}
                  </div>
                  <p className="font-semibold whitespace-nowrap tabular-nums">{euro(item.unitPrice * item.quantity)}</p>
                </li>
              );
            })}
          </ul>
          <div className="border-t border-gray-300 py-4 space-y-1 tabular-nums">
            {(quoteData.scontoAmount > 0 || !quoteData.ivaNascosta) && <p className={riga}><span>Imponibile</span><span>{euro(quoteData.imponibile)}</span></p>}
            {quoteData.scontoAmount > 0 && <p className={riga}><span>Sconto {quoteData.sconto}%</span><span>- {euro(quoteData.scontoAmount)}</span></p>}
            {!quoteData.ivaNascosta && <p className={riga}><span>IVA {quoteData.iva}%</span><span>{euro(quoteData.totaleIva)}</span></p>}
            <p className="flex justify-between gap-4 text-xl font-bold pt-1"><span>{quoteData.ivaNascosta ? 'Totale IVA esclusa' : 'Totale'}</span><span className="whitespace-nowrap">{euro(totale)}</span></p>
          </div>
        </section>

        {String(quoteData.note || '').trim() && (
          <section>
            <h2 className="text-lg font-bold mb-1">Note</h2>
            <p className="text-gray-800 break-words whitespace-pre-line">{quoteData.note.trim()}</p>
          </section>
        )}

        <section>
          <div className="flex items-center justify-between gap-3 mb-3">
            <h2 className="text-lg font-bold">Il foglio completo</h2>
            <button type="button" onClick={() => setStampa(true)} disabled={stampa} className="inline-flex items-center gap-2 text-sm font-semibold border border-gray-300 bg-white rounded-lg px-3 py-2 min-h-[44px] hover:bg-gray-50">
              {stampa ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} {stampa ? 'Preparo il PDF' : 'Scarica PDF'}
            </button>
          </div>
          <FoglioIntero><QuotePDFTemplate quoteData={foglio} userSettings={ditta} userEmail={account} isExporting includeRecap={false} /></FoglioIntero>
        </section>

        {!accettato && (
          <form onSubmit={accetta} noValidate className="bg-white border border-gray-300 rounded-lg p-4 space-y-3">
            <h2 className="text-lg font-bold">Va bene così?</h2>
            <p className="text-sm text-gray-600">Accettando confermi a {nomeDitta} il preventivo di {euro(totale)}{quoteData.ivaNascosta ? ' IVA esclusa' : ''}. È una conferma, non sostituisce la firma di un contratto. Puoi farlo fino al {giorno(dati.scade_il)}.</p>
            <div>
              <label htmlFor="nome-accetta" className="block text-sm font-semibold mb-1">Nome e cognome</label>
              <input id="nome-accetta" value={nome} onChange={(e) => { setNome(e.target.value); setErrore(''); }} maxLength={120} autoComplete="name" aria-invalid={!!errore} aria-describedby={errore ? 'errore-accetta' : undefined}
                className="w-full border border-gray-400 rounded-lg px-3 py-3 text-base focus:outline-none focus:ring-2 focus:ring-blue-600" />
              {errore && <p id="errore-accetta" role="alert" className="text-sm text-red-700 mt-1">{errore}</p>}
            </div>
            <button type="submit" disabled={invio} className="w-full bg-green-700 hover:bg-green-800 text-white font-bold rounded-lg py-3.5 text-base">
              {invio ? 'Invio la conferma' : 'Accetto il preventivo'}
            </button>
          </form>
        )}

        {(azienda?.phone || azienda?.email) && (
          <p className="text-sm text-gray-600">Domande? {nomeDitta}{azienda.phone ? <>, <a className="underline" href={`tel:${String(azienda.phone).replace(/[^\d+]/g, '')}`}>{azienda.phone}</a></> : null}{azienda.email ? <>, <a className="underline break-all" href={`mailto:${azienda.email}`}>{azienda.email}</a></> : null}</p>
        )}
      </div>

      {stampa && (
        <div aria-hidden="true" style={{ position: 'absolute', left: '-9999px', top: 0, opacity: 0, pointerEvents: 'none' }}>
          <div id="pdf-cliente-wrapper" style={{ width: '210mm', background: 'white', lineHeight: 1.5 }}>
            <QuotePDFTemplate quoteData={foglio} userSettings={ditta} userEmail={account} isExporting includeRecap={false} />
          </div>
        </div>
      )}
    </main>
  );
}
