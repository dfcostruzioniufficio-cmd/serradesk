import React, { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { Link, useNavigate } from 'react-router-dom';
import { Trash2, ExternalLink, CheckCircle, Clock, Truck, FileText, Euro, MessageCircle, Search, MoreVertical, Send, PhoneCall, Download, Loader2, Link2 } from 'lucide-react';
import { Button } from '../components/ui/button';
import { supabase } from '../lib/supabaseClient';
import { useUser } from '../contexts/UserContext';
import QuotePDFTemplate from '../components/QuotePDFTemplate';
import { esportaPdfPreventivo, nomeFilePdf } from '../lib/esportaPdfPreventivo';
import { preparaPreventivo } from '../lib/preventivoArchiviato';
import LinkClienteDialog, { COLONNE_LINK, statoLink } from '../components/LinkClienteDialog';
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from '../components/ui/dropdown-menu';

const STATI = ['Bozza', 'Bozza dal Web', 'Bozza (Stampata)', 'Inviato', 'Confermato', 'In Produzione', 'Consegnato'];
// "Bozza", "Bozza dal Web" e "Bozza (Stampata)" sono tutte, nella pratica,
// preventivi non ancora mandati al cliente - raggruppate in vista, anche
// se lo stato salvato resta distinto per non perdere l'origine.
const DRAFT_STATI = ['Bozza', 'Bozza dal Web', 'Bozza (Stampata)'];

export const STATO_COLORS = {
  'Bozza':             { bg: '#f3f4f6', text: '#374151', border: '#d1d5db' },
  'Bozza dal Web':     { bg: '#fef3c7', text: '#d97706', border: '#fde68a' }, // Giallo/Ambra per i lead web
  'Bozza (Stampata)':  { bg: '#e0e7ff', text: '#4338ca', border: '#a5b4fc' }, // Indigo tenue per distinguerla
  'Inviato':           { bg: '#dbeafe', text: '#1d4ed8', border: '#bfdbfe' },
  'Confermato':        { bg: '#dcfce7', text: '#15803d', border: '#bbf7d0' },
  'In Produzione':     { bg: '#fef08a', text: '#a16207', border: '#fde047' },
  'Consegnato':        { bg: '#ecfdf5', text: '#047857', border: '#a7f3d0' }
};

export default function OrdiniPage() {
  const [ordini, setOrdini] = useState([]);
  const [filtroStato, setFiltroStato] = useState('tutti');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const navigate = useNavigate();
  const { userSettings, session, needsPayment, settingsLoadFailed } = useUser();
  // Il preventivo che si sta trasformando in PDF senza riaprirlo: si disegna
  // nascosto in fondo alla pagina con lo stesso template del preventivatore.
  const [ordineInStampa, setOrdineInStampa] = useState(null);
  const [isExporting, setIsExporting] = useState(false);

  const handleScaricaPdf = (o) => {
    if (ordineInStampa) return;
    if (needsPayment) {
      toast.info('Serve un abbonamento attivo per scaricare il PDF.');
      return;
    }
    // Senza le impostazioni il PDF uscirebbe senza logo e senza nome azienda.
    if (settingsLoadFailed || !userSettings) {
      toast.info('Non ho ancora i dati della tua azienda: ricarica la pagina e riprova.');
      return;
    }
    const { avviso, quoteData, riferimento } = preparaPreventivo(o);
    if (avviso) {
      toast.info(avviso);
      return;
    }
    setOrdineInStampa({ filename: nomeFilePdf(o.cliente, riferimento), quoteData });
  };

  // I link con "Accetto": per ogni preventivo conta l'ultimo creato.
  const [links, setLinks] = useState({});
  const [ordineDelLink, setOrdineDelLink] = useState(null);

  const fetchLinks = async () => {
    const { data, error } = await supabase.from('preventivi_link').select(COLONNE_LINK).order('creato_il', { ascending: true });
    if (error) {
      console.error('Errore caricamento link:', error);
      return;
    }
    setLinks(Object.fromEntries((data || []).map(l => [l.ordine_id, l])));
  };

  const handleApriLink = (o) => {
    if (needsPayment) {
      toast.info('Serve un abbonamento attivo per creare il link.');
      return;
    }
    if (settingsLoadFailed || !userSettings) {
      toast.info('Non ho ancora i dati della tua azienda: ricarica la pagina e riprova.');
      return;
    }
    setOrdineDelLink(o);
  };

  // Anche dopo il si' del cliente la pagina resta apribile: si puo' chiudere
  // da qui, e chi ha accettato e quando resta scritto.
  const handleSpegniLink = async (ordineId) => {
    if (!window.confirm('Spegnere il link? Il cliente non potrà più aprire il preventivo da lì. La sua conferma resta scritta qui.')) return;
    const { error } = await supabase.rpc('link_preventivo_spegni', { p_ordine_id: ordineId });
    if (error) {
      toast.error('Non sono riuscito a spegnere il link. Riprova.');
      return;
    }
    await fetchLinks();
    toast.success('Link spento.');
  };

  // Il cliente puo' accettare mentre questa pagina e' aperta in un'altra
  // scheda: tornandoci sopra si rilegge, senza dover ricaricare.
  useEffect(() => {
    const torna = () => { if (document.visibilityState === 'visible') { fetchLinks(); fetchOrdini(); } };
    document.addEventListener('visibilitychange', torna);
    return () => document.removeEventListener('visibilitychange', torna);
  }, []);

  useEffect(() => {
    if (!ordineInStampa) return;
    (async () => {
      setIsExporting(true);
      // Il template deve disegnarsi e misurare le pagine prima della foto.
      await new Promise(resolve => setTimeout(resolve, 400));
      let html2pdf;
      try {
        html2pdf = (await import('html2pdf.js')).default;
      } catch {
        toast.info('Aggiornamento di sistema in corso, ricarico la pagina.');
        window.location.reload();
        return;
      }
      const element = document.getElementById('pdf-archivio-wrapper');
      try {
        if (!element) throw new Error('template del PDF non trovato');
        await esportaPdfPreventivo({ html2pdf, element, filename: ordineInStampa.filename, idWrapper: 'pdf-archivio-wrapper' });
      } catch (err) {
        console.error('Errore PDF dall\'archivio:', err);
        toast.error('Non sono riuscito a creare il PDF. Riprova.');
      } finally {
        setIsExporting(false);
        setOrdineInStampa(null);
      }
    })();
  }, [ordineInStampa]);

  useEffect(() => {
    fetchOrdini();
    fetchLinks();
  }, []);

  const fetchOrdini = async () => {
    setIsLoading(true);
    const { data, error } = await supabase
      .from('ordini')
      .select('*')
      .order('created_at', { ascending: false });
    
    if (error) {
      console.error('Errore caricamento ordini:', error);
    } else {
      setOrdini(data || []);
    }
    setIsLoading(false);
  };

  const updateStato = async (id, stato) => {
    const payload = { stato };
    // Registra quando un preventivo viene mandato al cliente, per poter
    // segnalare quelli rimasti senza risposta da troppi giorni.
    if (stato === 'Inviato') payload.inviato_at = new Date().toISOString();
    const { error } = await supabase.from('ordini').update(payload).eq('id', id);
    if (!error) {
      setOrdini(ordini.map(o => o.id === id ? { ...o, ...payload } : o));
    } else {
      toast.error('Errore aggiornamento stato');
    }
  };

  const deleteOrdine = async (id) => {
    if (window.confirm('Eliminare questo ordine?')) {
      const { error } = await supabase.from('ordini').delete().eq('id', id);
      if (!error) {
        setOrdini(ordini.filter(o => o.id !== id));
      } else {
        toast.error('Errore eliminazione ordine');
      }
    }
  };

  const handleAddPayment = async (ordineId, importo, dataPagamento) => {
    const ordine = ordini.find(o => o.id === ordineId);
    if (!ordine) return;
    
    // Extract items and metadata
    const items = [...(ordine.items || [])];
    let metaIndex = items.findIndex(i => i.type === 'metadata');
    let metadata = metaIndex >= 0 ? { ...items[metaIndex] } : { type: 'metadata' };
    
    // Add payment
    const pagamenti = metadata.pagamenti || [];
    pagamenti.push({ importo: Number(importo), data: dataPagamento, id: Date.now() });
    metadata.pagamenti = pagamenti;
    
    if (metaIndex >= 0) items[metaIndex] = metadata;
    else items.push(metadata);
    
    const { error } = await supabase.from('ordini').update({ items }).eq('id', ordineId);
    if (!error) {
      setOrdini(ordini.map(o => o.id === ordineId ? { ...o, items } : o));
      return true;
    }
    return false;
  };

  const handleDeletePayment = async (ordineId, paymentId) => {
    const ordine = ordini.find(o => o.id === ordineId);
    if (!ordine) return;
    
    const items = [...(ordine.items || [])];
    const metaIndex = items.findIndex(i => i.type === 'metadata');
    if (metaIndex < 0) return;
    
    let metadata = { ...items[metaIndex] };
    metadata.pagamenti = (metadata.pagamenti || []).filter(p => p.id !== paymentId);
    items[metaIndex] = metadata;
    
    const { error } = await supabase.from('ordini').update({ items }).eq('id', ordineId);
    if (!error) {
      setOrdini(ordini.map(o => o.id === ordineId ? { ...o, items } : o));
    }
  };

  const handleRiapri = (ordine) => {
    // We map backend fields to frontend local fields for the session storage restore if needed
    const frontendOrdine = {
      ...ordine,
      clientName: ordine.cliente
    };
    sessionStorage.setItem('sd_edit_ordine', JSON.stringify(frontendOrdine));
    navigate('/preventivi');
  };

  const FILTRI = ['tutti', 'Bozza', 'Inviato', 'Confermato', 'In Produzione', 'Consegnato'];
  const matchFiltro = (o, f) => f === 'tutti' ? true : (f === 'Bozza' ? DRAFT_STATI.includes(o.stato) : o.stato === f);

  const filtered = ordini
    .filter(o => matchFiltro(o, filtroStato))
    .filter(o => {
      const cerca = searchQuery.trim().toLowerCase();
      if (!cerca) return true;
      const rif = String((o.items || []).find(i => i.type === 'metadata')?.riferimento || '');
      const numero = o.numero ? `${o.numero}/${o.anno}` : '';
      return (o.cliente || '').toLowerCase().includes(cerca) || rif.toLowerCase().includes(cerca) || (numero && numero.startsWith(cerca));
    });
  const totaleValore = ordini.filter(o => o.stato === 'Confermato' || o.stato === 'In Produzione').reduce((s, o) => s + (o.totale || 0), 0);

  const giorniDaInvio = (inviatoAt) => {
    if (!inviatoAt) return null;
    return Math.floor((Date.now() - new Date(inviatoAt).getTime()) / (1000 * 60 * 60 * 24));
  };

  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [selectedOrderForPayment, setSelectedOrderForPayment] = useState(null);
  const [newPaymentAmount, setNewPaymentAmount] = useState('');
  const [newPaymentDate, setNewPaymentDate] = useState(new Date().toISOString().split('T')[0]);

  const onAddPaymentSubmit = async () => {
    const amt = parseFloat(newPaymentAmount);
    if (isNaN(amt) || amt <= 0) return toast.error('Importo non valido');
    const success = await handleAddPayment(selectedOrderForPayment.id, amt, newPaymentDate);
    if (success) {
      setPaymentModalOpen(false);
      setNewPaymentAmount('');
    } else {
      toast.error('Errore durante il salvataggio del pagamento');
    }
  };

  const handleWhatsApp = (e, phone, order) => {
    e.stopPropagation();
    let finalPhone = phone;
    if (!finalPhone) {
      finalPhone = window.prompt("Numero di telefono non trovato nel preventivo.\nInserisci qui il numero di cellulare (es. 3331234567) per inviare il messaggio:");
      if (!finalPhone) return;
    }
    let cleanPhone = finalPhone.replace(/\D/g, '');
    if (!cleanPhone.startsWith('39') && cleanPhone.length >= 9) {
      cleanPhone = '39' + cleanPhone;
    }
    const text = encodeURIComponent(`Buongiorno ${order.cliente},\nti invio in allegato il preventivo concordato per i tuoi nuovi infissi. Resto a disposizione per qualsiasi chiarimento!`);
    window.open(`https://wa.me/${cleanPhone}?text=${text}`, '_blank');
  };

  return (
    <div className="space-y-6">
      <div className="max-w-5xl mx-auto">

        {/* Header */}
        <div className="mb-6">
          <h1 className="text-3xl font-bold text-[#1a365d]">Archivio Ordini</h1>
          <p className="text-sm text-gray-500">Gestisci lo stato di ogni preventivo/ordine</p>
        </div>

        {/* Header rimosso, spostato nella DashboardPage dedicata */}

        {/* Ricerca cliente */}
        <div className="relative mb-4 max-w-sm">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Cerca per cliente, riferimento o numero..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-400"
          />
        </div>

        {/* Filtro stato */}
        <div className="flex gap-2 mb-5 flex-wrap">
          {FILTRI.map(s => (
            <button key={s} onClick={() => setFiltroStato(s)}
              className={`px-4 py-1.5 rounded-full text-sm font-semibold border transition-all ${
                filtroStato === s
                  ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]'
                  : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'
              }`}>
              {s === 'tutti' ? `Tutti (${ordini.length})` : `${s} (${ordini.filter(o => matchFiltro(o, s)).length})`}
            </button>
          ))}
        </div>

        {/* Lista ordini */}
        {filtered.length === 0 && (
          <div className="bg-white rounded-2xl border-dashed border-2 border-gray-200 p-12 text-center text-gray-400">
            {ordini.length === 0
              ? <>Nessun ordine salvato. Vai in <Link to="/preventivi" className="text-blue-600 underline">Preventivi</Link> e clicca "Salva Ordine".</>
              : 'Nessun ordine con questo filtro.'}
          </div>
        )}

        <div className="space-y-3">
          {filtered.sort((a,b) => b.id.localeCompare(a.id)).map(o => {
            const sc = STATO_COLORS[o.stato] || STATO_COLORS['Bozza'];
            const meta = (o.items || []).find(i => i.type === 'metadata') || {};
            const pagamenti = meta.pagamenti || [];
            const totIncassato = pagamenti.reduce((acc, p) => acc + Number(p.importo), 0);
            const rimanente = Number(o.totale || 0) - totIncassato;
            const isSaldato = rimanente <= 0;
            const displayItems = (o.items || []).filter(i => i.type !== 'metadata');
            const isDraftStato = DRAFT_STATI.includes(o.stato);
            // I pagamenti contano solo dopo che il preventivo è stato mandato:
            // mostrarli su una bozza mai inviata è rumore. Restano visibili se
            // per qualche motivo esiste già uno storico (es. acconto anticipato).
            const showPagamenti = !isDraftStato || pagamenti.length > 0;
            const giorni = o.stato === 'Inviato' ? giorniDaInvio(o.inviato_at) : null;
            const link = links[o.id];
            const comeLink = statoLink(link);
            // Il link serve finche' il preventivo non e' confermato.
            const puoLink = isDraftStato || o.stato === 'Inviato';

            return (
              <div key={o.id} className="bg-white rounded-2xl border shadow-sm overflow-hidden">
                <div className="p-4 pb-3">
                  <div className="flex justify-between items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="font-bold text-gray-900 text-lg truncate" title={o.id}>{o.cliente}</span>
                        <span
                          className="text-xs font-bold px-2.5 py-0.5 rounded-full border shrink-0"
                          style={{ color: sc.text, borderColor: sc.border, background: sc.bg }}>
                          {isDraftStato ? 'Bozza' : o.stato}
                        </span>
                        {o.stato === 'Bozza dal Web' && (
                          <span className="text-[10px] text-amber-600 font-semibold uppercase tracking-wide">da web</span>
                        )}
                        {giorni !== null && (
                          <span className={`text-[11px] font-semibold ${giorni >= 3 ? 'text-red-600' : 'text-gray-400'}`}>
                            {giorni === 0 ? 'inviato oggi' : `inviato ${giorni}g fa`}
                          </span>
                        )}
                      </div>
                      {String(meta.riferimento || '').trim() && (
                        <div className="text-sm font-semibold text-blue-700 mb-0.5 break-words">{String(meta.riferimento).trim()}</div>
                      )}
                      <div className="text-sm text-gray-500">
                        {o.numero ? <span className="font-semibold text-gray-600">n. {o.numero}/{o.anno} · </span> : null}{new Date(o.created_at).toLocaleDateString('it-IT')} · {displayItems.length} articoli · <b className="text-gray-700">€ {(Number(o.totale) || 0).toFixed(2)}</b>
                      </div>

                      {comeLink === 'accettato' && (
                        <p className="text-sm text-green-700 font-semibold mt-1 break-words">
                          Accettato da {link.accettato_nome} il {new Date(link.accettato_il).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          {link.cambiato_dopo && <span className="text-amber-700"> · ha accettato € {Number(link.totale).toFixed(2)}, poi il preventivo è stato modificato</span>}
                          {!link.spento_il && <button type="button" onClick={() => handleSpegniLink(o.id)} className="ml-2 font-normal text-gray-500 underline hover:text-red-600">Spegni il link</button>}
                        </p>
                      )}
                      {puoLink && comeLink === 'attivo' && <p className="text-sm text-gray-500 mt-1">Link attivo fino al {new Date(link.scade_il).toLocaleDateString('it-IT')}</p>}
                      {puoLink && comeLink === 'modificato' && <p className="text-sm text-amber-700 mt-1">Preventivo cambiato: il link mandato al cliente non funziona più</p>}
                      {puoLink && comeLink === 'scaduto' && <p className="text-sm text-amber-700 mt-1">Link scaduto</p>}

                      {showPagamenti && (
                        <div className="mt-3 flex items-center gap-4 text-xs flex-wrap">
                          <div className="bg-gray-50 px-3 py-1.5 rounded-md border flex items-center gap-2">
                            <span className="text-gray-500 font-medium">Incassato:</span>
                            <span className="font-bold text-gray-800">€ {totIncassato.toFixed(2)}</span>
                          </div>
                          <div className={`px-3 py-1.5 rounded-md border flex items-center gap-2 ${isSaldato && Number(o.totale)>0 ? 'bg-green-50 border-green-200 text-green-700' : 'bg-red-50 border-red-200 text-red-700'}`}>
                            <span className="font-medium">{isSaldato && Number(o.totale)>0 ? 'Saldato!' : 'Da incassare:'}</span>
                            {!isSaldato && <span className="font-bold">€ {rimanente.toFixed(2)}</span>}
                          </div>
                          <Button variant="outline" size="sm" className="h-7 text-xs bg-white" onClick={() => { setSelectedOrderForPayment(o); setPaymentModalOpen(true); }}>
                            <Euro size={12} className="mr-1" /> Aggiungi Pagamento
                          </Button>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col-reverse items-end sm:flex-row sm:items-center gap-2 shrink-0">
                      {puoLink && (
                        <Button variant="outline" onClick={() => handleApriLink(o)} className="text-xs font-bold h-9">
                          <Link2 size={14} className="mr-1.5" /> Link cliente
                        </Button>
                      )}
                      {isDraftStato && (
                        <Button onClick={() => updateStato(o.id, 'Inviato')} className="bg-[#1e3a5f] hover:bg-[#16293f] text-white text-xs font-bold h-9">
                          <Send size={14} className="mr-1.5" /> Segna come inviato
                        </Button>
                      )}
                      {o.stato === 'Inviato' && (
                        <Button onClick={() => updateStato(o.id, 'Confermato')} className="bg-green-600 hover:bg-green-700 text-white text-xs font-bold h-9">
                          <CheckCircle size={14} className="mr-1.5" /> Confermato
                        </Button>
                      )}

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="outline" className="h-9 w-9 p-0 text-gray-500 shrink-0">
                            <MoreVertical size={16} />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                          <DropdownMenuItem onClick={(e) => handleWhatsApp(e, meta.clientData?.phone || '', o)} className="text-green-600 cursor-pointer">
                            <MessageCircle size={14} className="mr-2" /> WhatsApp
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleRiapri(o)} className="text-blue-600 cursor-pointer">
                            <ExternalLink size={14} className="mr-2" /> Riapri e modifica
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleScaricaPdf(o)} disabled={!!ordineInStampa} className="text-gray-700 cursor-pointer">
                            <Download size={14} className="mr-2" /> Scarica PDF
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <div className="px-2 py-1.5 text-[10px] font-bold text-gray-400 uppercase tracking-wide">Cambia stato</div>
                          {STATI.map(s => (
                            <DropdownMenuItem key={s} disabled={o.stato === s} onClick={() => updateStato(o.id, s)} className="cursor-pointer text-xs">
                              {s}
                            </DropdownMenuItem>
                          ))}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => deleteOrdine(o.id)} className="text-red-500 focus:text-red-600 cursor-pointer">
                            <Trash2 size={14} className="mr-2" /> Elimina
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                </div>

                {/* Articoli */}
                <div className="border-t border-gray-100 px-4 py-2 flex flex-wrap gap-2 bg-gray-50/50">
                  {displayItems.slice(0, 6).map((item, ii) => (
                    <span key={ii} className="text-[11px] bg-white border border-gray-200 text-gray-600 px-2 py-1 rounded-md shadow-sm">
                      {item.model || item.customDescription || 'Articolo'} {item.width && item.height ? `${item.width}×${item.height}mm` : ''} ×{item.quantity}
                    </span>
                  ))}
                  {displayItems.length > 6 && <span className="text-xs text-gray-400">+{displayItems.length - 6} altri</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Payment Modal */}
      {paymentModalOpen && selectedOrderForPayment && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="p-5 border-b flex justify-between items-center bg-gray-50">
              <h3 className="font-bold text-lg text-gray-800">Pagamenti - {selectedOrderForPayment.cliente}</h3>
              <button onClick={() => setPaymentModalOpen(false)} className="text-gray-400 hover:text-gray-800"><Trash2 size={18} className="opacity-0"/>Chiudi</button>
            </div>
            
            <div className="p-5 space-y-4">
              <div className="flex justify-between items-center bg-blue-50 p-3 rounded-lg border border-blue-100">
                <span className="text-sm font-semibold text-blue-800">Totale Ordine:</span>
                <span className="text-lg font-bold text-blue-900">€ {(Number(selectedOrderForPayment.totale)||0).toFixed(2)}</span>
              </div>
              
              <div>
                <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Storico Pagamenti</h4>
                {((selectedOrderForPayment.items || []).find(i => i.type === 'metadata')?.pagamenti || []).length === 0 ? (
                  <p className="text-sm text-gray-400 italic">Nessun pagamento registrato.</p>
                ) : (
                  <ul className="space-y-2 max-h-40 overflow-y-auto">
                    {((selectedOrderForPayment.items || []).find(i => i.type === 'metadata')?.pagamenti || []).map(p => (
                      <li key={p.id} className="flex justify-between items-center bg-gray-50 border p-2 rounded text-sm">
                        <span>{new Date(p.data).toLocaleDateString('it-IT')}</span>
                        <div className="flex items-center gap-3">
                          <span className="font-bold text-green-600">€ {Number(p.importo).toFixed(2)}</span>
                          <button onClick={() => handleDeletePayment(selectedOrderForPayment.id, p.id)} aria-label="Elimina pagamento" className="text-red-400 hover:text-red-600"><Trash2 size={14}/></button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="border-t pt-4">
                <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Aggiungi Nuovo Acconto/Saldo</h4>
                <div className="flex gap-2">
                  <input type="date" value={newPaymentDate} onChange={e => setNewPaymentDate(e.target.value)} className="border rounded p-2 text-sm w-1/2" />
                  <div className="relative w-1/2">
                    <span className="absolute left-3 top-2 text-gray-500">€</span>
                    <input type="number" placeholder="Importo" value={newPaymentAmount} onChange={e => setNewPaymentAmount(e.target.value)} className="border rounded p-2 pl-7 text-sm w-full font-bold" />
                  </div>
                </div>
                <Button onClick={onAddPaymentSubmit} className="w-full mt-3 bg-green-600 hover:bg-green-700 text-white">Registra Pagamento</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {ordineDelLink && (
        <LinkClienteDialog
          ordine={ordineDelLink}
          link={links[ordineDelLink.id]}
          userSettings={userSettings}
          userEmail={session?.user?.email}
          onChiudi={() => setOrdineDelLink(null)}
          onCambiato={() => Promise.all([fetchLinks(), fetchOrdini()])}
        />
      )}

      {ordineInStampa && (
        <>
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-gray-900 text-white text-sm font-semibold px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2">
            <Loader2 size={16} className="animate-spin" /> Preparo il PDF...
          </div>
          {/* Nascosto: lo stesso template del preventivatore, per il PDF */}
          <div style={{ position: 'absolute', left: '-9999px', top: 0, opacity: 0, pointerEvents: 'none' }}>
            <div id="pdf-archivio-wrapper" style={{ width: '210mm', background: 'white', lineHeight: 1.5 }}>
              <QuotePDFTemplate
                quoteData={ordineInStampa.quoteData}
                userSettings={userSettings}
                userEmail={session?.user?.email}
                isExporting={isExporting}
                includeRecap={false}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
