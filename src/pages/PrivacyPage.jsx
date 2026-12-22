import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

// Informativa ai sensi degli artt. 13-14 GDPR, con la parte sui cookie.
// Il titolare per ora resta "SerraDesk": il titolare ha deciso il 18/12/2026
// di completarlo (nome e sede) quando aprira' la partita IVA.
const H2 = 'text-2xl font-bold text-gray-900 mt-8 mb-4';

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-slate-50 py-12 px-6">
      <div className="max-w-4xl mx-auto bg-white p-8 md:p-12 rounded-3xl shadow-sm border border-gray-100">
        <Link to="/" className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-gray-800 transition-colors mb-8">
          <ArrowLeft size={16} /> Torna alla Homepage
        </Link>

        <h1 className="text-4xl font-black text-gray-900 mb-8">Informativa sulla Privacy e sui Cookie</h1>
        <div className="prose prose-slate max-w-none text-gray-700 space-y-6">
          <p>
            Ai sensi del Regolamento UE 2016/679 (GDPR), la presente informativa descrive come vengono trattati i dati personali
            degli utenti ("Utente") della piattaforma in cloud SerraDesk ("Software" o "Piattaforma") e dei visitatori del sito serradesk.it.
          </p>

          <h2 className={H2}>1. Titolare del Trattamento</h2>
          <p>
            Il Titolare del trattamento dei dati di registrazione e di abbonamento è <strong>SerraDesk</strong>,
            contattabile all'indirizzo <a href="mailto:info@serradesk.it" className="text-blue-600 hover:underline">info@serradesk.it</a>.
          </p>

          <h2 className={H2}>2. Quali dati trattiamo</h2>
          <ul className="list-disc pl-6 space-y-1">
            <li>Dati dell'account: indirizzo email, password (conservata in forma cifrata), nome dell'azienda e dati che l'Utente inserisce nelle impostazioni (logo, indirizzo, partita IVA).</li>
            <li>Dati dell'abbonamento: piano, scadenza, importi pagati. I dati della carta di pagamento li tratta solo Stripe: SerraDesk non li vede e non li conserva.</li>
            <li>Dati tecnici: indirizzo IP, tipo di browser, data e ora delle richieste, registrati dai server per sicurezza e per individuare gli errori.</li>
            <li>Comunicazioni: le email che l'Utente invia a info@serradesk.it.</li>
          </ul>

          <h2 className={H2}>3. Finalità e basi giuridiche</h2>
          <ul className="list-disc pl-6 space-y-1">
            <li>Creare e gestire l'account ed erogare il servizio: esecuzione del contratto (art. 6.1.b GDPR).</li>
            <li>Gestire pagamenti, contabilità e adempimenti fiscali: obbligo di legge (art. 6.1.c GDPR).</li>
            <li>Assistenza tecnica e comunicazioni di servizio (manutenzioni, novità che riguardano il programma): esecuzione del contratto (art. 6.1.b GDPR).</li>
            <li>Sicurezza della piattaforma, prevenzione degli abusi e statistiche di visita anonime: legittimo interesse del Titolare (art. 6.1.f GDPR).</li>
          </ul>
          <p>
            Fornire i dati dell'account è necessario per usare il servizio: senza, non è possibile creare l'account.
            Non vengono prese decisioni basate unicamente su trattamenti automatizzati, né viene fatta profilazione.
            I dati non vengono venduti né usati per pubblicità.
          </p>

          <h2 className={H2}>4. I dati dei clienti dell'Utente</h2>
          <p>
            Per i dati che l'Utente (il serramentista) inserisce nella Piattaforma sui <em>propri</em> clienti finali (nomi, indirizzi,
            telefoni nella Rubrica e nei Preventivi), per il nome e la data che il cliente finale lascia quando accetta un preventivo
            dal link ricevuto, e per le richieste che i clienti finali inviano dal preventivatore pubblicato sul sito
            dell'Utente, <strong>l'Utente è Titolare del Trattamento</strong>. SerraDesk agisce solo come <strong>Responsabile del Trattamento</strong>
            (art. 28 GDPR): conserva quei dati per conto dell'Utente, secondo le sue istruzioni, e non li usa per alcuno scopo proprio.
            Le condizioni di questo incarico sono nei <Link to="/termini" className="text-blue-600 hover:underline">Termini di Servizio</Link>.
          </p>

          <h2 className={H2}>5. A chi vengono comunicati i dati</h2>
          <p>Per erogare il servizio SerraDesk si appoggia a fornitori che trattano i dati solo per suo conto, come responsabili del trattamento:</p>
          <ul className="list-disc pl-6 space-y-1">
            <li><strong>Supabase</strong>: database e accesso all'account. I dati sono conservati su server nell'Unione Europea (Francoforte, Germania).</li>
            <li><strong>Vercel</strong>: pubblicazione del sito e statistiche di visita anonime, senza cookie.</li>
            <li><strong>Stripe</strong>: pagamento degli abbonamenti.</li>
            <li><strong>Aruba</strong>: casella di posta info@serradesk.it.</li>
          </ul>
          <p>
            Vercel e Stripe hanno sede anche negli Stati Uniti: l'eventuale trasferimento dei dati fuori dall'Unione Europea avviene
            sulla base del Data Privacy Framework UE-USA o delle clausole contrattuali standard approvate dalla Commissione Europea.
            I dati possono inoltre essere comunicati alle autorità quando lo impone la legge.
          </p>

          <h2 className={H2}>6. Per quanto tempo</h2>
          <p>
            I dati dell'account sono conservati finché l'account è attivo. Quando l'account viene cancellato, i dati vengono rimossi
            dai sistemi, salvo quelli che la legge impone di conservare per fini fiscali e contabili (di norma 10 anni).
            I registri tecnici dei server vengono cancellati automaticamente dopo pochi giorni.
          </p>

          <h2 className={H2}>7. Sicurezza</h2>
          <p>
            Il sito funziona solo con connessione cifrata (HTTPS). L'accesso ai dati è protetto da autenticazione e ogni Utente vede
            solo i propri dati. Nessun sistema connesso a internet è sicuro al 100%, ma le misure di sicurezza vengono controllate
            e aggiornate con regolarità.
          </p>

          <h2 className={H2}>8. I tuoi diritti</h2>
          <p>
            In ogni momento puoi chiedere l'accesso ai tuoi dati, la rettifica, la cancellazione, la limitazione del trattamento,
            la portabilità, e opporti al trattamento basato sul legittimo interesse (artt. 15-22 GDPR), scrivendo a{' '}
            <a href="mailto:info@serradesk.it" className="text-blue-600 hover:underline">info@serradesk.it</a>.
            Se ritieni che il trattamento non sia corretto, puoi presentare reclamo al Garante per la protezione dei dati personali
            (<a href="https://www.garanteprivacy.it" target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">www.garanteprivacy.it</a>).
          </p>

          <h2 id="cookie" className={H2}>9. Cookie</h2>
          <p>
            Il sito <strong>non usa cookie di profilazione, di pubblicità o di terze parti</strong>. Usa solo strumenti tecnici
            necessari al funzionamento, per i quali la legge non richiede il consenso (art. 122 del Codice Privacy e Linee guida del
            Garante del 10 giugno 2021). Per questo non compare alcun banner.
          </p>
          <ul className="list-disc pl-6 space-y-1">
            <li><strong>Accesso all'account</strong>: dopo il login il browser conserva un codice di sessione (nella memoria locale del browser), che serve a restare collegati. Si cancella uscendo dall'account.</li>
            <li><strong>Lavoro in corso e preferenze</strong>: la bozza del preventivo che stai compilando, per non perderla se chiudi la pagina, e se hai già visto la guida iniziale. Restano solo nel tuo browser.</li>
            <li><strong>Funzionamento offline</strong>: l'app salva nel browser una copia dei propri file, per aprirsi più velocemente.</li>
            <li><strong>Statistiche di visita</strong>: anonime e aggregate, raccolte da Vercel senza cookie e senza identificare il visitatore.</li>
          </ul>
          <p>
            Anche i caratteri tipografici sono serviti direttamente da serradesk.it: navigando il sito, il tuo indirizzo IP non viene
            inviato a servizi esterni come Google Fonts. Puoi comunque cancellare cookie e dati del sito dalle impostazioni del browser.
          </p>

          <div className="mt-12 pt-8 border-t border-gray-100 text-sm text-gray-500">
            Ultimo aggiornamento: Dicembre 2026.<br />
            Per richieste inerenti alla privacy: info@serradesk.it
          </div>
        </div>
      </div>
    </div>
  );
}
