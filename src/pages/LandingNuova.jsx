import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet';
import { MoveDiagonal } from 'lucide-react';
import '@fontsource-variable/archivo/wdth.css';
import './LandingNuova.css';
import WindowPreview from '../components/WindowPreview';
import ShutterPreview from '../components/ShutterPreview';
import BlindataPreview from '../components/BlindataPreview';
import SEOManager from '../components/SEOManager';
import { dimensioniDisegno } from '../lib/scalaDisegno';

/**
 * Pagina iniziale. Si apre sul lavoro vero: una finestra col metro attaccato,
 * che il visitatore tira per un angolo mentre misure e prezzo cambiano. La
 * stessa finestra finisce poi nel foglio per il cliente. I disegni sono quelli
 * del configuratore, non immagini.
 *
 * Niente animazioni che partono da sole e niente sezioni che trattengono lo
 * scorrimento: il titolare le ha fatte togliere a dicembre 2026.
 *
 * Porta solo a pagine che esistono gia' (/preventivi, /login, /guida, ...).
 */

const MODELLI = [
  { id: '1', nome: 'Finestra 1 anta', numAnte: 1, apertura: 'Battente', w: 800, h: 1300 },
  { id: '2', nome: 'Finestra 2 ante', numAnte: 2, apertura: 'Battente', w: 1480, h: 1540 },
  { id: '3', nome: 'Finestra 3 ante', numAnte: 3, apertura: 'Battente', w: 1900, h: 1400 },
  { id: 'pf', nome: 'Portafinestra', numAnte: 2, apertura: 'Battente', w: 1200, h: 2200 },
  { id: 'sc', nome: 'Scorrevole', numAnte: 2, apertura: 'Scorrevole', w: 2000, h: 2200 },
  { id: 'fx', nome: 'Fisso', numAnte: 1, apertura: 'Fisso', w: 1200, h: 1200 },
];
const COLORI = [['Bianco', '#f8fafc'], ['Antracite', '#555555'], ['Noce', '#8B5A2B'], ['Nero', '#222222']];

const MIN = 400;
const MAX_TIRO = { w: 2400, h: 2300 };

const stringi = (n, a, b) => Math.max(a, Math.min(b, n));
// Il punto delle migliaia a mano: it-IT non lo mette sotto 10.000.
const euro = (n) => {
  const [int, dec] = Number(n).toFixed(2).split('.');
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + dec + ' €';
};
const misura = (v) => stringi(Number(v) || 0, MIN, 4000);

/**
 * Un disegno del configuratore alla scala chiesta (pixel per millimetro). I
 * componenti lo fanno piccolo, per la cella del PDF: qui si ingrandisce con
 * zoom e non con transform, che su Safari sfoca. La striscia sotto, riservata
 * alle quote, si taglia.
 */
function Disegno({ di: Componente = WindowPreview, maxW = 142, scala, width, height, ...resto }) {
  const { dW } = dimensioniDisegno({ width, height, maxW, maxH: 200 });
  return (
    <div className="ln-disegno" style={{ width: width * scala, height: height * scala }}>
      <div style={{ zoom: (width * scala) / dW, width: dW }}>
        <Componente isExporting width={width} height={height} handlePosition="right" {...resto} />
      </div>
    </div>
  );
}

// Il nastro: tacche ogni centimetro (o 5), numeri in centimetri come sul metro.
function Metro({ verso, mm, scala }) {
  const passo = scala * 100 >= 21 ? 100 : 200;
  const fitto = scala * 10 >= 2.2 ? 10 : 50;
  const asse = verso === 'o' ? '90deg' : '0deg';
  const riga = (ogni, lungo) => {
    const px = ogni * scala;
    const dim = verso === 'o' ? `100% ${lungo}px` : `${lungo}px 100%`;
    const pos = verso === 'o' ? '0 0' : '100% 0';
    return `repeating-linear-gradient(${asse}, transparent 0 ${px - 1}px, #23292c ${px - 1}px ${px}px) ${pos} / ${dim} no-repeat`;
  };
  const numeri = [];
  for (let n = passo; n <= mm; n += passo) numeri.push(n);
  return (
    <>
      <div className={`ln-metro ${verso}`} aria-hidden="true" style={{ background: `${riga(passo, 28)}, ${riga(fitto, 7)}, #ffc61a` }}>
        {numeri.map((n) => (
          <span key={n} className="ln-tacca" style={verso === 'o' ? { left: n * scala } : { bottom: n * scala }}>{n / 10}</span>
        ))}
      </div>
      <span className={`ln-gancio ${verso}`} aria-hidden="true" />
      <span className={`ln-quota ${verso}`}>{mm} mm</span>
    </>
  );
}

function Scena({ modello, colore, w, h, onMisure }) {
  const ref = useRef(null);
  const tiro = useRef(null);
  const [spazio, setSpazio] = useState({ w: 640, h: 560 });
  const [tirato, setTirato] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const leggi = () => setSpazio({ w: el.clientWidth, h: el.clientHeight });
    leggi();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const oss = new ResizeObserver(leggi);
    oss.observe(el);
    return () => oss.disconnect();
  }, []);

  const largo = spazio.w - 74 - 34;
  const alto = spazio.h - 90 - 42;
  // Scala fissa finche' ci sta: tirando, la finestra deve crescere davvero.
  const scala = Math.max(0.03, Math.min(largo / MAX_TIRO.w, alto / MAX_TIRO.h, largo / w, alto / h));

  const giu = (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    tiro.current = { x: e.clientX, y: e.clientY, w, h, scala };
  };
  const muovi = (e) => {
    const t = tiro.current;
    if (!t) return;
    const nuovo = (v, d, max) => Math.round(stringi(v + d / t.scala, MIN, Math.max(max, v)) / 10) * 10;
    onMisure(nuovo(t.w, e.clientX - t.x, MAX_TIRO.w), nuovo(t.h, t.y - e.clientY, MAX_TIRO.h));
    setTirato(true);
  };
  const su = () => { tiro.current = null; };

  return (
    <div ref={ref} className="ln-scena">
      <div className="ln-vano" style={{ width: w * scala, height: h * scala }}>
        <Disegno scala={scala} width={w} height={h} numAnte={modello.numAnte} apertura={modello.apertura} frameColor={colore} />
        <Metro verso="o" mm={w} scala={scala} />
        <Metro verso="v" mm={h} scala={scala} />
        {/* Con la tastiera le misure si scrivono nei campi sotto. */}
        <div className="ln-presa" aria-hidden="true" onPointerDown={giu} onPointerMove={muovi} onPointerUp={su} onPointerCancel={su}>
          <MoveDiagonal size={22} />
        </div>
        {!tirato && <span className="ln-aiuto" aria-hidden="true">Tira l’angolo per cambiare le misure</span>}
      </div>
    </div>
  );
}

const PROSPETTO = [
  { nome: 'Finestra', width: 900, height: 1300, props: { numAnte: 1, antaRibalta: true, frameColor: 'Bianco' } },
  { nome: 'Con sopraluce', width: 1300, height: 1700, props: { numAnte: 2, hasSopraluce: true, sopraluceHeight: 420, frameColor: 'Antracite' } },
  { nome: 'Vasistas', width: 1000, height: 600, props: { numAnte: 1, soloRibalta: true, frameColor: 'Bianco' } },
  { nome: 'Portafinestra', width: 1200, height: 2300, props: { numAnte: 2, frameColor: 'Noce' } },
  { nome: 'Scorrevole', width: 2200, height: 2300, props: { numAnte: 2, apertura: 'Scorrevole', frameColor: 'Antracite' } },
  { nome: 'Persiana', width: 1200, height: 1400, di: ShutterPreview, props: { numAnte: 2, frameColor: 'Verde' } },
  { nome: 'Porta blindata', width: 900, height: 2300, di: BlindataPreview, maxW: 160, props: { frameColor: 'Noce' } },
];

const RESTO = [
  ['Il tuo listino', 'Prezzo al metro quadro, al metro o al pezzo, con i tuoi profili, i tuoi vetri e i minimi di fatturazione.'],
  ['Archivio dei preventivi', 'Li ritrovi per cliente, riferimento o numero e riscarichi il PDF.'],
  ['In cantiere dal telefono', 'Si apre nel browser del telefono e del computer. Non c’è niente da installare.'],
  ['Abaco in PDF', 'La tabella di tutti i serramenti con disegni e misure, da dare al geometra o in cantiere.'],
  ['Trasmittanza Uw', 'Calcolata per ogni serramento con la UNI EN ISO 10077-1. Non sostituisce i certificati dei produttori di profili e vetri.'],
  ['Il resto del lavoro', 'Tapparelle, zanzariere, cassonetti, posa e smaltimento: li aggiungi come voci dello stesso preventivo.'],
];

const COMPRESO = [
  'Preventivi illimitati', 'PDF con il tuo logo', 'Archivio di profili e vetri',
  'Rubrica dei clienti', 'Abaco in PDF', 'Scheda della trasmittanza in PDF',
];

const vaiAiPrezzi = (e) => {
  e.preventDefault();
  document.getElementById('prezzi')?.scrollIntoView({ behavior: 'instant', block: 'start' });
  window.history.replaceState(null, '', '#prezzi');
};

export default function LandingNuova({ anteprima = false }) {
  const [modello, setModello] = useState(MODELLI[1]);
  const [w, setW] = useState(MODELLI[1].w);
  const [h, setH] = useState(MODELLI[1].h);
  const [colore, setColore] = useState('Antracite');
  const [listino, setListino] = useState(450);
  const [ditta, setDitta] = useState('');
  const [stretto, setStretto] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.('(max-width: 640px)');
    if (!mq) return undefined;
    const leggi = () => setStretto(mq.matches);
    leggi();
    mq.addEventListener?.('change', leggi);
    return () => mq.removeEventListener?.('change', leggi);
  }, []);

  const wOk = misura(w);
  const hOk = misura(h);
  const mq = (wOk * hOk) / 1e6;
  const prezzo = mq * (Number(listino) || 0);
  const iva = Math.round(prezzo * 22) / 100;
  const mqScritti = mq.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const scegli = (id) => {
    const m = MODELLI.find((x) => x.id === id);
    setModello(m); setW(m.w); setH(m.h);
  };
  const soloNumeri = (f) => (e) => f(e.target.value.replace(/\D/g, '').slice(0, 4));

  return (
    <main className="ln">
      <SEOManager title="Software Preventivi per Serramentisti" path="/" />
      <Helmet>{anteprima && <meta name="robots" content="noindex, nofollow" />}</Helmet>

      <header className="ln-nav">
        <div className="ln-in">
          <Link to="/" className="ln-marca"><img src="/logo.png" alt="" />SerraDesk</Link>
          <nav className="ln-nav-voci" aria-label="Principale">
            <a href="#prezzi" onClick={vaiAiPrezzi}>Prezzi</a>
            <Link to="/guida" className="ln-solo-largo">Guide</Link>
            <Link to="/login">Accedi</Link>
            <Link to="/preventivi" className="ln-btn ln-solo-largo">Apri il configuratore</Link>
          </nav>
        </div>
      </header>

      <section className="ln-banco">
        <div className="ln-in">
          <div className="ln-banco-griglia">
            <div className="ln-intro">
              <h1>Prendi le misure, il preventivo è fatto</h1>
              <p>SerraDesk disegna il serramento, calcola il prezzo dal tuo listino e prepara il PDF con il tuo logo.</p>
              <div className="ln-azioni">
                <Link to="/preventivi" className="ln-btn">Apri il configuratore</Link>
                <span className="ln-nota">Lo provi senza iscriverti</span>
              </div>
            </div>
            <Scena modello={modello} colore={colore} w={wOk} h={hOk} onMisure={(a, b) => { setW(a); setH(b); }} />
          </div>

          <div className="ln-comandi">
            <label className="largo">
              <span className="ln-etich">Modello</span>
              <select className="ln-campo" value={modello.id} onChange={(e) => scegli(e.target.value)}>
                {MODELLI.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
              </select>
            </label>
            <div className="largo" role="group" aria-label="Colore">
              <span className="ln-etich">Colore: {colore}</span>
              <div className="ln-colori">
                {COLORI.map(([nome, hex]) => (
                  <button key={nome} type="button" className="ln-colore" aria-label={nome} aria-pressed={colore === nome} onClick={() => setColore(nome)} style={{ background: hex }} />
                ))}
              </div>
            </div>
            <label>
              <span className="ln-etich">Largo, mm</span>
              <input className="ln-campo" inputMode="numeric" value={w} onChange={soloNumeri(setW)} onBlur={() => setW(wOk)} />
            </label>
            <label>
              <span className="ln-etich">Alto, mm</span>
              <input className="ln-campo" inputMode="numeric" value={h} onChange={soloNumeri(setH)} onBlur={() => setH(hOk)} />
            </label>
            <label>
              <span className="ln-etich">Tuo €/m²</span>
              <input className="ln-campo" inputMode="numeric" value={listino} onChange={soloNumeri(setListino)} />
            </label>
            <div className="ln-totale">
              <span>{mqScritti} m² × {Number(listino) || 0} €</span>
              <strong>{euro(prezzo)}</strong>
            </div>
          </div>
        </div>
      </section>

      <section className="ln-sez">
        <div className="ln-in ln-foglio-griglia">
          <div>
            <h2>Il tuo cliente riceve un foglio così</h2>
            <p>Con il disegno di ogni serramento, le misure e il totale. Numero e IVA li mette il programma. È la finestra che hai appena misurato.</p>
            <label className="ln-ditta" style={{ display: 'block' }}>
              <span className="ln-etich">Scrivi il nome della tua ditta</span>
              <input className="ln-campo" value={ditta} maxLength={40} autoComplete="off" placeholder="Rossi Serramenti" onChange={(e) => setDitta(e.target.value)} />
            </label>
          </div>
          <div className="ln-tavolo">
            <div className="ln-foglio">
              <div className="ln-foglio-testa">
                <b>{ditta.trim() || 'Rossi Serramenti'}</b>
                <span style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>Preventivo<br />n. 19/{new Date().getFullYear()}</span>
              </div>
              <div className="ln-foglio-voce">
                <Disegno scala={Math.min((stretto ? 104 : 170) / wOk, 190 / hOk)} width={wOk} height={hOk} numAnte={modello.numAnte} apertura={modello.apertura} frameColor={colore} />
                <div>
                  <h3>{modello.nome}</h3>
                  <dl>
                    <dt>Misure</dt><dd>{wOk} × {hOk} mm</dd>
                    <dt>Colore</dt><dd>{colore}</dd>
                    <dt>Superficie</dt><dd>{mqScritti} m²</dd>
                  </dl>
                </div>
              </div>
              <div className="ln-foglio-conti">
                <div><span>Imponibile</span><span>{euro(prezzo)}</span></div>
                <div><span>IVA 22%</span><span>{euro(iva)}</span></div>
                <div><span>Totale</span><span>{euro(prezzo + iva)}</span></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="ln-prospetto">
        <div className="ln-sez">
          <div className="ln-in">
            <h2>Disegna tutto quello che monti</h2>
            <p>Scegli il modello e scrivi le misure. Se non c’è, lo componi tu con il disegno libero.</p>
          </div>
          <div className="ln-fila" tabIndex={0} role="group" aria-label="Tipi di serramento">
            {PROSPETTO.map(({ nome, width, height, di, maxW, props }) => (
              <figure key={nome}>
                <div style={{ height: 264 }}>
                  <Disegno di={di} maxW={maxW} scala={0.112} width={width} height={height} {...props} />
                </div>
                <figcaption>{nome}<small>{width} × {height}</small></figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      <section className="ln-sez">
        <div className="ln-in ln-resto">
          <h2>Fatto da un serramentista</h2>
          <dl>
            {RESTO.map(([titolo, testo]) => (
              <div key={titolo}><dt><h3>{titolo}</h3></dt><dd>{testo}</dd></div>
            ))}
          </dl>
        </div>
      </section>

      <section id="prezzi" className="ln-prezzo ln-sez">
        <div className="ln-in ln-prezzo-griglia">
          <div>
            <h2>Un piano solo, con dentro tutto</h2>
            <p>Il configuratore lo provi senza iscriverti. Con l’abbonamento salvi i preventivi e scarichi i PDF con il tuo logo.</p>
          </div>
          <div className="ln-tariffe">
            <div className="ln-tariffa">
              <strong>35 €</strong>
              <span>al mese</span>
              <Link to="/login?mode=signup" className="ln-btn chiaro">Abbonati al mese</Link>
            </div>
            <div className="ln-tariffa">
              <strong>350 €</strong>
              <span>all’anno, risparmi 70 €</span>
              <Link to="/login?mode=signup" className="ln-btn">Abbonati all’anno</Link>
            </div>
          </div>
          <ul className="ln-compreso">{COMPRESO.map((c) => <li key={c}>{c}</li>)}</ul>
        </div>
      </section>

      <section className="ln-fine">
        <div className="ln-in ln-sez ln-fine-griglia">
          <h2>Il prossimo preventivo provalo qui</h2>
          <div className="ln-azioni" style={{ marginTop: 0 }}>
            <Link to="/preventivi" className="ln-btn scuro">Apri il configuratore</Link>
            <a className="ln-link" href="mailto:info@serradesk.it">info@serradesk.it</a>
          </div>
        </div>
      </section>

      <footer className="ln-piede">
        <div className="ln-in">
          <span>© {new Date().getFullYear()} SerraDesk</span>
          <nav aria-label="Piè di pagina">
            <Link to="/guida">Guide</Link>
            <Link to="/guida/modello-preventivo-infissi-gratis">Modello preventivo gratis</Link>
            <Link to="/termini">Termini di Servizio</Link>
            <Link to="/privacy">Privacy e cookie</Link>
            <a href="mailto:info@serradesk.it">Supporto</a>
          </nav>
        </div>
      </footer>
    </main>
  );
}
