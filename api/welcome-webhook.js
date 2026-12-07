import nodemailer from 'nodemailer';
import { createClient } from '@supabase/supabase-js';

/**
 * Parte a ogni nuova iscrizione (trigger "Email Benvenuto" su auth.users in
 * Supabase) e manda due mail:
 *  - a info@serradesk.it, l'avviso: chi si e' iscritto e a che ora. Chi si
 *    iscrive non ha giorni di prova e trova subito la pagina dei piani: se
 *    nessuno se ne accorge, entra, sbatte contro il muro e se ne va. Le
 *    iscrizioni di settembre e quelle della sera del 2 ottobre sono passate
 *    cosi', senza che nessuno le vedesse;
 *  - all'iscritto, un benvenuto che gli dice cosa fare e come scriverci.
 */

const AVVISI_A = process.env.NOTIFY_EMAIL || 'info@serradesk.it';
// Oltre questa eta' un account non e' piu' "appena iscritto": la chiamata e'
// vecchia o finta, e non si manda niente.
const MAX_MINUTI = 15;

const escape = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Metodo non consentito' });
  }

  const authHeader = req.headers['authorization'];
  if (process.env.WEBHOOK_SECRET && authHeader !== `Bearer ${process.env.WEBHOOK_SECRET}`) {
    return res.status(401).json({ error: 'Non autorizzato' });
  }

  const record = req.body?.record || {};
  if (!record.id || !record.email) {
    return res.status(400).json({ error: 'Nessun utente nel payload' });
  }

  // La chiave del trigger non e' mai stata impostata su Vercel: senza questo
  // controllo chiunque poteva chiamare questa pagina e far partire mail a
  // nome di SerraDesk verso indirizzi a caso. Si spedisce solo se l'utente
  // esiste davvero, con quella email, e si e' iscritto da pochi minuti.
  // Senza queste due variabili non si puo' verificare niente: e' un guasto di
  // configurazione, non una richiesta da rifiutare, e cosi' si distingue.
  if (!process.env.VITE_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error('welcome-webhook: mancano VITE_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
    return res.status(500).json({ error: 'Configurazione mancante' });
  }
  const supabaseAdmin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

  let utente;
  try {
    const { data, error } = await supabaseAdmin.auth.admin.getUserById(record.id);
    if (error || !data?.user) throw error || new Error('utente non trovato');
    utente = data.user;
  } catch (e) {
    console.error('Iscrizione non verificata:', e?.message || e);
    return res.status(403).json({ error: 'Iscrizione non verificata' });
  }
  const minuti = (Date.now() - new Date(utente.created_at).getTime()) / 60000;
  // -1 e non 0: l'orologio di Vercel puo' essere un attimo indietro rispetto
  // al database, e l'iscritto appena creato risulterebbe "dal futuro".
  if ((utente.email || '').toLowerCase() !== String(record.email).toLowerCase() || !(minuti >= -1 && minuti <= MAX_MINUTI)) {
    return res.status(403).json({ error: 'Iscrizione non verificata' });
  }

  // Una sola volta per iscritto: chi si crea un account e ripete la chiamata
  // non puo' far partire mail a raffica (ne' fare bloccare la casella per
  // troppi invii). Prima di spedire si mette il segno "in corso", che blocca
  // le chiamate ripetute; "benvenuto_inviato" si scrive solo dopo, se la mail
  // e' partita davvero. Prima si scriveva "inviato" in partenza, e ad A L
  // Installazioni (5 ottobre, quando il sito non aveva ancora la password di
  // info@) risultava mandato un benvenuto mai arrivato.
  const meta = { ...(utente.app_metadata || {}) };
  if (meta.benvenuto_inviato || meta.benvenuto_in_corso) {
    return res.status(200).json({ gia_inviato: true });
  }
  // Ogni segno si aggiunge ai precedenti: quello finale non deve cancellare
  // "in corso".
  const segna = async (campi) => {
    Object.assign(meta, campi);
    try {
      // supabase-js non lancia: un rifiuto torna in "error" e va letto qui.
      const { error } = await supabaseAdmin.auth.admin.updateUserById(utente.id, { app_metadata: { ...meta } });
      if (error) console.error('welcome-webhook: segno sul benvenuto non salvato:', error.message || error);
    } catch (e) {
      console.error('welcome-webhook: segno sul benvenuto non salvato:', e?.message || e);
    }
  };
  await segna({ benvenuto_in_corso: new Date().toISOString() });

  const email = utente.email;
  const quando = new Date(utente.created_at).toLocaleString('it-IT', {
    timeZone: 'Europe/Rome', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
  });

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT) || 465,
    secure: (Number(process.env.SMTP_PORT) || 465) === 465,
    // Sulla 587 la cifratura e' obbligatoria: senza, se il server non la
    // propone, la password viaggerebbe in chiaro.
    requireTLS: (Number(process.env.SMTP_PORT) || 465) !== 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  const mittente = `"SerraDesk" <${process.env.SMTP_USER}>`;

  // Le due mail partono indipendenti: se una fallisce l'altra arriva lo stesso.
  const [avviso, benvenuto] = await Promise.allSettled([
    transporter.sendMail({
      from: mittente,
      to: AVVISI_A,
      subject: `Nuovo iscritto: ${email}`,
      text: [
        `Si e' appena iscritto ${email} (${quando}).`,
        '',
        'Non ha giorni di prova: sta vedendo la pagina dei piani.',
        'Per dargli la prova: chiedilo a Claude, oppure su Supabase metti piano Trial e data di scadenza.',
        `Per scrivergli: rispondi a ${email}.`,
      ].join('\n'),
    }),
    transporter.sendMail({
      from: mittente,
      to: email,
      // Copia nascosta a info@: le mail spedite dal sito non finiscono fra le
      // "Inviate" della webmail, e senza copia non c'era modo di vedere se il
      // benvenuto a un iscritto era partito.
      bcc: AVVISI_A,
      replyTo: AVVISI_A,
      subject: 'Benvenuto su SerraDesk',
      text: [
        'Buongiorno,',
        '',
        "grazie per l'iscrizione a SerraDesk, il programma per fare preventivi di serramenti con il disegno di ogni finestra.",
        '',
        "Il configuratore lo puo' provare subito. Per salvare i preventivi e scaricare il PDF con il suo logo serve l'abbonamento: si attiva in un minuto e si disdice quando vuole.",
        "Se prima di abbonarsi vuole provarlo, risponda a questa mail dicendoci di cosa si occupa: valutiamo se attivarle qualche giorno di prova gratuita.",
        '',
        'Buon lavoro,',
        'SerraDesk',
        AVVISI_A,
      ].join('\n'),
      html: `
        <div style="font-family: Helvetica, Arial, sans-serif; max-width: 560px; color: #1f2937; font-size: 15px; line-height: 1.6;">
          <p>Buongiorno,</p>
          <p>grazie per l'iscrizione a <b>SerraDesk</b>, il programma per fare preventivi di serramenti con il disegno di ogni finestra.</p>
          <p>Il configuratore lo può provare subito. Per salvare i preventivi e scaricare il PDF con il suo logo serve l'abbonamento: si attiva in un minuto e si disdice quando vuole.</p>
          <p>Se prima di abbonarsi vuole provarlo, <b>risponda a questa mail</b> dicendoci di cosa si occupa: valutiamo se attivarle qualche giorno di prova gratuita.</p>
          <p>Buon lavoro,<br>SerraDesk<br><a href="mailto:${escape(AVVISI_A)}" style="color:#2563eb">${escape(AVVISI_A)}</a></p>
        </div>`,
    }),
  ]);

  const esito = (r) => (r.status === 'fulfilled' ? 'inviata' : `errore: ${r.reason?.code || ''} ${r.reason?.message || r.reason}`);
  const codice = (r) => (r.status === 'fulfilled' ? 'inviata' : `errore ${r.reason?.code || r.reason?.responseCode || 'sconosciuto'}`);
  // Nei log di Vercel resta il motivo vero di un invio fallito (credenziali,
  // porta, server): prima si leggeva solo "Errore durante invio email". Nella
  // risposta solo il codice: chi chiama non deve sapere com'e' fatto il server.
  console.log('Nuova iscrizione', email, '- avviso:', esito(avviso), '- benvenuto:', esito(benvenuto));

  // Il segno "in corso" resta in ogni caso, cosi' una chiamata ripetuta non
  // rispedisce l'avviso; accanto si scrive com'e' andata, da leggere in
  // Supabase (app_metadata dell'utente).
  await segna(benvenuto.status === 'fulfilled'
    ? { benvenuto_inviato: new Date().toISOString() }
    : { benvenuto_errore: `${new Date().toISOString()} ${codice(benvenuto)}` });

  // Se non parte l'avviso a info@ e' un errore anche se il benvenuto e'
  // arrivato: e' l'avviso che fa accorgere di chi si iscrive.
  if (avviso.status === 'rejected') {
    return res.status(500).json({ error: 'Errore durante invio email', avviso: codice(avviso), benvenuto: codice(benvenuto) });
  }
  return res.status(200).json({ avviso: codice(avviso), benvenuto: codice(benvenuto) });
}
