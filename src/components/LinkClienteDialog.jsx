import React, { useState } from 'react';
import { toast } from 'sonner';
import { Copy, Loader2, Mail, MessageCircle, Power, Send } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Button } from './ui/button';
import { supabase } from '../lib/supabaseClient';
import { copiaPerIlLink, preparaPreventivo } from '../lib/preventivoArchiviato';

export const COLONNE_LINK = 'id, token, ordine_id, totale, creato_il, scade_il, spento_il, spento_perche, accettato_il, accettato_nome, cambiato_dopo';

/** A che punto e' il link di un preventivo. */
export function statoLink(link) {
  if (!link) return null;
  if (link.accettato_il) return 'accettato';
  if (link.spento_il) return link.spento_perche === 'modifica' ? 'modificato' : 'spento';
  return new Date(link.scade_il).getTime() <= Date.now() ? 'scaduto' : 'attivo';
}

const giorno = (d) => new Date(d).toLocaleDateString('it-IT');

export default function LinkClienteDialog({ ordine, link, userSettings, userEmail, onChiudi, onCambiato }) {
  const [lavoro, setLavoro] = useState(false);
  const attivo = statoLink(link) === 'attivo';
  const indirizzo = attivo ? `${window.location.origin}/p/${link.token}` : '';
  const messaggio = `Buongiorno,\npuò vedere il preventivo per i suoi serramenti a questo indirizzo:\n${indirizzo}\n\nSe va bene, può accettarlo direttamente dalla pagina. Il link vale fino al ${attivo ? giorno(link.scade_il) : ''}.\n\nResto a disposizione.`;
  const contatti = (ordine.items || []).find(i => i?.type === 'metadata')?.clientData || {};

  const crea = async () => {
    setLavoro(true);
    try {
      // Si rilegge dal database: la lista puo' essere aperta da ore.
      const { data: fresco, error } = await supabase.from('ordini').select('*').eq('id', ordine.id).maybeSingle();
      if (error || !fresco) throw error || new Error('preventivo non trovato');
      const { avviso, quoteData } = preparaPreventivo(fresco);
      if (avviso) { toast.info(avviso); return; }
      const { error: errore } = await supabase.rpc('link_preventivo_crea', {
        p_ordine_id: ordine.id,
        p_copia: copiaPerIlLink(quoteData, userSettings, userEmail),
      });
      if (errore) throw errore;
      await onCambiato();
    } catch (err) {
      console.error('Link del preventivo:', err);
      toast.error(/confermato/.test(err?.message || '')
        ? 'Questo preventivo è già confermato: ricarica la pagina.'
        : 'Non sono riuscito a creare il link. Riprova.');
    } finally {
      setLavoro(false);
    }
  };

  const spegni = async () => {
    if (!window.confirm('Spegnere il link? Il cliente non potrà più aprire il preventivo da lì.')) return;
    setLavoro(true);
    const { error } = await supabase.rpc('link_preventivo_spegni', { p_ordine_id: ordine.id });
    if (error) toast.error('Non sono riuscito a spegnere il link. Riprova.');
    else { await onCambiato(); toast.success('Link spento.'); }
    setLavoro(false);
  };

  const copia = async () => {
    try {
      await navigator.clipboard.writeText(indirizzo);
      toast.success('Link copiato.');
    } catch {
      toast.info('Tieni premuto sul link per copiarlo.');
    }
  };

  const whatsapp = () => {
    // Senza numero si apre WhatsApp con la scelta del contatto.
    let numero = String(contatti.phone || '').replace(/\D/g, '').replace(/^00/, '');
    if (numero.length >= 9 && numero.length <= 10) numero = `39${numero}`;
    if (numero.length < 11) numero = '';
    window.open(`https://wa.me/${numero}?text=${encodeURIComponent(messaggio)}`, '_blank', 'noopener');
  };

  const email = `mailto:${encodeURIComponent(contatti.email || '').replace('%40', '@')}?subject=${encodeURIComponent(`Preventivo ${userSettings?.company_name || ''}`.trim())}&body=${encodeURIComponent(messaggio)}`;

  return (
    <Dialog open onOpenChange={(aperto) => { if (!aperto) onChiudi(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Link per {ordine.cliente}</DialogTitle>
          <DialogDescription>
            {attivo
              ? `Manda questo indirizzo al cliente. Vale fino al ${giorno(link.scade_il)}.`
              : 'Il cliente apre il preventivo dal telefono e può accettarlo con un tasto.'}
          </DialogDescription>
        </DialogHeader>

        {attivo ? (
          <div className="space-y-3">
            <div className="text-sm bg-gray-50 border rounded-lg p-3 break-all select-all">{indirizzo}</div>
            <div className="grid grid-cols-3 gap-2">
              <Button onClick={copia} className="bg-[#1e3a5f] hover:bg-[#16293f] text-white px-2"><Copy size={15} className="mr-1.5" /> Copia</Button>
              <Button onClick={whatsapp} variant="outline" className="px-2"><MessageCircle size={15} className="mr-1.5" /> WhatsApp</Button>
              <Button asChild variant="outline" className="px-2"><a href={email}><Mail size={15} className="mr-1.5" /> Email</a></Button>
            </div>
            <p className="text-xs text-gray-500">Chi ha il link vede il preventivo. Se modifichi il preventivo il link si spegne e ne crei uno nuovo.</p>
            <button type="button" onClick={spegni} disabled={lavoro} className="text-sm text-red-600 hover:underline inline-flex items-center gap-1.5">
              <Power size={14} /> Spegni il link
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {statoLink(link) === 'modificato' && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">Il preventivo è cambiato dopo l&apos;invio: il vecchio link non funziona più. Creane uno nuovo.</p>}
            {statoLink(link) === 'scaduto' && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">Il link è scaduto il {giorno(link.scade_il)}. Creane uno nuovo.</p>}
            <ul className="text-sm text-gray-600 list-disc pl-5 space-y-1">
              <li>Vale 15 giorni e puoi spegnerlo quando vuoi.</li>
              <li>Il preventivo passa a &quot;Inviato&quot;. Quando il cliente accetta, passa a &quot;Confermato&quot;.</li>
              <li>È una conferma, non una firma: per i lavori grossi fai firmare anche il contratto.</li>
            </ul>
            <Button onClick={crea} disabled={lavoro} className="w-full bg-[#1e3a5f] hover:bg-[#16293f] text-white">
              {lavoro ? <Loader2 size={16} className="mr-2 animate-spin" /> : <Send size={16} className="mr-2" />} Crea il link
            </Button>
            <p className="text-xs text-gray-500">Se preferisci il PDF, scaricalo dal menu con i tre puntini e mandalo come sempre.</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
