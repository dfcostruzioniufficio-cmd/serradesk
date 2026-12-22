// Titolo e sottotitolo come vanno letti dal cliente. Si ripuliscono qui, al
// momento di stampare, cosi' si correggono anche i preventivi gia' salvati:
// il cassonetto non ha ante, e "Profilo Personalizzato" non dice niente.
export const titoloArticolo = (item) => {
  let t = item.description2 || `${item.apertura || ''} ${item.numAnte ? item.numAnte + ' Ante' : ''}`.trim();
  // Gli articoli salvati prima avevano "BATTENTE 5 ANTE: ANTE 2, 3 E 4
  // FISSE; ...": il prefisso ripeteva quello che l'elenco gia' dice.
  t = t.replace(/^.*?\d+ ANT[AE]: (?=ANT[AE] \d)/, '');
  return item.apertura === 'Cassonetto' ? t.replace(/\s+\d+\s+ANT[AE]\b/i, '') : t;
};
export const sottotitoloArticolo = (text) => String(text || '')
  .replace(/\s*-\s*Profilo Personalizzato$/i, '')
  .replace(/^Profilo Personalizzato$/i, '');
