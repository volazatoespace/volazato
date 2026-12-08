/* Espace Volazato — appli hors ligne (PWA) v1.1
 * Les saisies sont gardées sur l'appareil, puis envoyées au Google Sheet
 * dès qu'il y a du réseau. Aucune donnée n'est stockée sur GitHub. */
'use strict';

const VERSION = '1.5.1';
const LS = { cfg: 'vz_cfg', file: 'vz_file', hist: 'vz_hist', vus: 'vz_notifies', ref: (r) => 'vz_ref_' + r, journalVu: 'vz_journal_vu' };
const VERROU_MINUTES = 5;
const MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const MOIS_JIRAMA = ['JANVIER', 'FEVRIER', 'MARS', 'AVRIL', 'MAI', 'JUIN', 'JUILLET', 'AOUT', 'SEPT', 'OCT', 'NOV', 'DEC'];
const TYPES_FIN = ['💚 REVENU', '🔴 DÉPENSE', '🔵 TRANSFERT', '💛 ÉPARGNE', '🩸 DETTE'];
const COMPTES = ['💵 Espèces', '📱 Orange Money', '📱 Mvola', '🏦 Banque', '💰 Épargne', '💵 Espèces Partenaire'];
const STATUTS = ['✅ Payé', '⏳ En attente', '🔴 En retard', '➖ N/A'];
const QUI_FIN = ['Vous', 'Partenaire', 'Les deux'];
const QUI_STOCK = ['Gérant', 'Employé', 'Autre'];
const SALLES = [{ v: 'Saphir', l: 'Saphir (200 pers. max)' }, { v: 'Rubis', l: 'Rubis (150 pers. max)' }, { v: 'Émeraude', l: 'Émeraude (50 pers. max)' }];
const PRESTATIONS = [['presSalle', 'Location salle'], ['presTerrasse', 'Location terrasse'], ['presTraiteur', 'Service traiteur']];
const FORMULES = ['Repas servi à table', 'Buffet à volonté'];
const MODES_PAIE = ['Espèces', 'Mobile money', 'Virement'];
const COMPTEURS = [{ v: 'salle', l: 'Volazato Salle' }, { v: 'petite', l: 'Petite salle + Maison' }];
// Montants du contrat : [clé, libellé imprimé, libellé du formulaire, type, aide]. Même ordre que dans le script Google.
const LIGNES_CONTRAT = [
  ['locSalle', 'LOCATION DE LA SALLE', 'Location de la salle', 'presSalle'],
  ['locTerrasse', 'LOCATION DE LA TERRASSE', 'Location de la terrasse', 'presTerrasse'],
  ['sono', 'LOCATION SONO, PHOTOBOOTH, LUMIÈRES ET EFFETS SPÉCIAUX', 'Location sono, photobooth, lumières et effets spéciaux', 'option'],
  ['parasol', 'LOCATION PARASOL GASY', 'Location parasol gasy', 'option'],
  ['chapiteau', 'LOCATION CHAPITEAU', 'Location chapiteau', 'option'],
  ['congelateur', 'LOCATION CONGÉLATEUR', 'Location congélateur', 'option'],
  ['droitSono', 'DROIT DE SONO', 'Droit de sono', 'option', "Si le client ne prend pas la sono de l'Espace"],
  ['droitBouchon', 'DROIT DE BOUCHON', 'Droit de bouchon', 'option', "Si le client apporte des boissons de l'extérieur"],
  ['droitElec', "DROIT POUR L'ÉLECTRICITÉ", "Droit pour l'électricité", 'option', 'Appareils électroménagers : four, robot mixeur…'],
  ['locMateriel', 'AUTRE LOCATION DE MATÉRIEL', 'Autre location de matériel', 'base'],
  ['caution', 'CAUTION', 'Caution', 'base'],
  ['traiteur', 'SERVICE TRAITEUR', 'Service traiteur (location de la salle incluse)', 'presTraiteur'],
  ['boissons', 'COMMANDE BOISSONS', 'Commande boissons', 'base']];
// Met à 0 les montants des prestations ou options non choisies (la salle est incluse dans le tarif traiteur)
function nettoyerMontants(o) {
  const d = Object.assign({}, o);
  LIGNES_CONTRAT.forEach(([k, , , t]) => {
    let garder = true;
    if (t === 'option') garder = o['opt_' + k] === 'oui';
    else if (t !== 'base') garder = o[t] === 'oui' && !(k === 'locSalle' && o.presTraiteur === 'oui');
    d[k] = garder ? num(o[k]) : 0;
    delete d['opt_' + k];
  });
  return d;
}
const EMPLOYEUR = { nom: 'Espace Volazato', adresse: 'Andohanimandroseza, route vers Ambohipo, 101 Antananarivo', contact: '034 46 070 77' };
const CATS_DEFAUT = ['🏠 Kojakoja an-trano', '🛒 Sakafo', '🚗 Transport', '🏥 Santé', '📚 FORMATION', '💡 JIRAMA', '📶 Internet / Téléphone',
  '🎉 Loisirs', '👗 Vêtements', '🧑‍💼 Karama mpiasa', '🏢 LOCATION / Traiteur', '💊 Pharmacie', '🏦 Frais bancaires', '🎁 Cadeaux', '🚨 Imprévus', '📦 Autres'];
const NOTIF_DEFAUT = { email: 'oui', saisies: 'oui', stock: 'oui', jirama: 'oui', jiramaSeuilKwh: '20', jiramaJours: '7' };

/* ---------- État local ---------- */
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
let cfg = load(LS.cfg, null);              // { url, profils: { reception: {nom, code, pin}, direction: {...} } }
if (cfg && !cfg.profils) cfg = null;       // ancienne version : on reconfigure
let file = load(LS.file, []);              // saisies en attente d'envoi
let hist = load(LS.hist, []);              // dernières saisies envoyées
let actif = null;                          // profil déverrouillé : 'reception' | 'direction'
let ref = {};
let route = { v: 'accueil', p: null };
let enCours = false;
let derniereErreur = '';
let derniereActivite = Date.now();
(() => {                                   // garde le profil ouvert si on recharge la page juste après
  const s = load('vz_session', null);
  if (s && cfg && cfg.profils[s.r] && Date.now() - s.t < VERROU_MINUTES * 60000) { actif = s.r; ref = load(LS.ref(actif), {}); }
})();

/* ---------- Outils ---------- */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const pad = (n) => String(n).padStart(2, '0');
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const aujourdHui = () => isoDate(new Date());
const ar = (n) => Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/[  ]/g, ' ') + ' Ar';
const dFr = (iso) => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : (iso || ''); };
const dhFr = (iso) => iso ? new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const num = (v) => { const n = Number(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.')); return isNaN(n) ? 0 : n; };
const estDirection = () => actif === 'direction';
const profil = () => (cfg && actif ? cfg.profils[actif] : null);
const nomProfil = (r) => (r === 'direction' ? 'Direction' : 'Réception');
const ligne = (a, b, droite, attrs) => `<div class="item" ${attrs || ''}><div class="l"><div class="a">${a}</div>${b ? `<div class="b">${b}</div>` : ''}</div>${droite != null ? `<div class="r">${droite}</div>` : ''}</div>`;

async function hacher(pin, sel) {
  const data = new TextEncoder().encode('volazato|' + sel + '|' + pin);
  if (crypto.subtle) {
    const h = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 0; for (const b of data) h = (h * 31 + b) >>> 0; return 'x' + h.toString(16);
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 3200);
}

/* ---------- Données affichées = Sheet + saisies pas encore envoyées ---------- */
function sommeContrat(c) { return LIGNES_CONTRAT.reduce((a, l) => a + num(c[l[0]]), 0); }
function totalContrat(c) { return sommeContrat(c) - num(c.cautionDeduite); }
const statutContrat = (c) => (c.reste < 0 ? '💸 À rembourser' : c.reste === 0 ? '✅ Soldé' : (num(c.paye) > 0 ? '⏳ Avance versée' : '🔴 Non payé'));
function nomClient(c) { return [c.nom, c.prenom].filter(Boolean).join(' '); }
// Anciennes fiches sans prestations : on considère une location de salle
const aPresta = (c, label) => (c.prestations ? String(c.prestations).includes(label) : label === 'Location salle' && !!c.salle);
const lieu = (c) => [c.salle && (aPresta(c, 'Location salle') || aPresta(c, 'Service traiteur')) ? 'Salle ' + c.salle : '', aPresta(c, 'Location terrasse') ? 'Terrasse' : ''].filter(Boolean).join(' + ');
const listePrestations = (c) => PRESTATIONS.map((p) => p[1]).filter((l) => aPresta(c, l));
const ligneHtmlPlat = (i, nom, qte) => `<div class="plat" data-i="${i}"><input name="platNom_${i}" placeholder="Nom du plat" value="${esc(nom || '')}"><input name="platQte_${i}" placeholder="Qté" inputmode="numeric" value="${esc(qte || '')}"><button type="button" class="suppr-plat" aria-label="Retirer">✕</button></div>`;

function donnees() {
  const d = JSON.parse(JSON.stringify(ref || {}));
  ['produits', 'stock', 'contrats', 'equipe', 'paie', 'fiches', 'releves', 'journal'].forEach((k) => { d[k] = d[k] || []; });
  d.recharges = d.recharges || { salle: [], petite: [] };
  d.categories = (d.categories && d.categories.length) ? d.categories : CATS_DEFAUT;
  d.notif = Object.assign({}, NOTIF_DEFAUT, d.notif || {}, load('vz_notif_' + actif, {}));
  for (const op of file.filter((o) => o.role === actif)) {
    const x = op.data;
    if (op.type === 'stock') {
      let s = d.stock.find((p) => p.nom === x.nom);
      if (!s) { s = { nom: x.nom, qte: 0 }; d.stock.push(s); }
      s.qte += (x.mouvement === 'Sortie' ? -1 : 1) * num(x.quantite);
      s.attente = true;
    } else if (op.type === 'contrat') {
      const i = d.contrats.findIndex((c) => c.numero === x.numero);
      const c = Object.assign(i >= 0 ? d.contrats[i] : { paye: 0 }, x, { attente: true });
      c.total = totalContrat(c);
      c.reste = c.total - num(c.paye);
      if (i < 0) d.contrats.push(c);
    } else if (op.type === 'caution') {
      const c = d.contrats.find((k) => k.numero === x.numero);
      if (c) { Object.assign(c, { cautionDeduite: num(x.deduite), etatMateriel: x.etat, cautionLe: x.date, attente: true }); c.total = totalContrat(c); c.reste = c.total - num(c.paye); }
    } else if (op.type === 'paiement') {
      const c = d.contrats.find((k) => k.numero === x.numero);
      if (c) { c.paye = num(c.paye) + num(x.montant); c.reste = num(c.total) - c.paye; c.attente = true; }
    } else if (op.type === 'releve') {
      d.releves.push({ date: x.date, quand: new Date(`${x.date}T${x.heure || '12:00'}`).toISOString(), compteur: x.compteur === 'petite' ? 'Petite salle + Maison' : 'Volazato Salle', kwh: num(x.kwh), attente: true });
    } else if (op.type === 'jirama') {
      (d.recharges[x.compteur] = d.recharges[x.compteur] || []).push(Object.assign({}, x, { attente: true }));
    } else if (op.type === 'equipe') {
      const i = d.equipe.findIndex((e) => (x.ligne && e.ligne === x.ligne) || e.nom === x.nom);
      if (i >= 0) Object.assign(d.equipe[i], x, { salaire: num(x.salaire), attente: true });
      else d.equipe.push(Object.assign({}, x, { salaire: num(x.salaire), attente: true }));
    } else if (op.type === 'paie') {
      const p = d.paie.find((k) => k.mois === x.mois && k.nom === x.nom);
      if (p) Object.assign(p, { paye: x.paye, ficheRemise: x.ficheRemise, net: netFiche(x), attente: true });
      const i = d.fiches.findIndex((f) => f.mois === x.mois && String(f.annee) === String(x.annee) && f.nom === x.nom);
      if (i >= 0) d.fiches[i] = Object.assign({}, x); else d.fiches.push(Object.assign({}, x));
    } else if (op.type === 'reglages') {
      Object.assign(d.notif, x);
    }
  }
  const sansApos = (x) => String(x || '').replace(/^'/, '');
  d.contrats.forEach((c) => { c.telephone = sansApos(c.telephone); });
  d.equipe.forEach((e) => { e.telephone = sansApos(e.telephone); e.cin = sansApos(e.cin); });
  for (const c of d.contrats) {
    if (c.attente) c.statut = statutContrat(c);
  }
  return d;
}

/* ---------- Alertes (stock, JIRAMA, saisies de la réception) ---------- */
function alertes(d) {
  const n = d.notif, out = [];
  if (n.stock === 'oui') {
    d.stock.forEach((s) => {
      const p = d.produits.find((x) => x.nom === s.nom);
      if (p && p.seuil > 0 && s.qte < p.seuil) out.push({ cle: `stock|${s.nom}|${s.qte}`, type: 'stock', texte: `Stock bas : ${s.nom} (${s.qte}, seuil ${p.seuil})` });
    });
  }
  if (n.jirama === 'oui') {
    const seuil = num(n.jiramaSeuilKwh), jours = num(n.jiramaJours);
    COMPTEURS.forEach((c) => {
      const rl = d.releves.filter((r) => r.compteur === c.l);
      const der = rl[rl.length - 1];
      if (!der) { out.push({ cle: `jirama|vide|${c.v}|${aujourdHui()}`, type: 'jirama', texte: `JIRAMA ${c.l} : aucun relevé de consommation saisi` }); return; }
      if (seuil && der.kwh < seuil) out.push({ cle: `jirama|bas|${c.v}|${der.kwh}`, type: 'jirama', texte: `JIRAMA ${c.l} : plus que ${der.kwh} kWh, prévoir une recharge` });
      const age = (Date.now() - new Date(der.quand || der.date).getTime()) / 86400000;
      if (jours && age > jours) out.push({ cle: `jirama|vieux|${c.v}|${aujourdHui()}`, type: 'jirama', texte: `JIRAMA ${c.l} : pas de relevé depuis ${Math.floor(age)} jours` });
    });
  }
  d.contrats.filter((c) => c.reste < 0).forEach((c) => out.push({ cle: `caution|${c.numero}|${c.reste}`, type: 'jirama', texte: `Caution à rendre : ${nomClient(c)} (${ar(-c.reste)})` }));
  if (estDirection() && n.saisies === 'oui') {
    const vu = load(LS.journalVu, '');
    const nouv = d.journal.filter((j) => j.profil === 'Réception' && j.recu > vu);
    if (nouv.length) out.push({ cle: `saisies|${nouv[0].id}`, type: 'saisies', texte: `${nouv.length} nouvelle(s) saisie(s) de la réception`, go: 'controle' });
  }
  return out;
}

async function notifier() {
  if (!actif || !('Notification' in window) || Notification.permission !== 'granted') return;
  const deja = load(LS.vus, {});
  const nouvelles = alertes(donnees()).filter((a) => !deja[a.cle]);
  if (!nouvelles.length) return;
  nouvelles.forEach((a) => { deja[a.cle] = Date.now(); });
  Object.keys(deja).forEach((k) => { if (Date.now() - deja[k] > 30 * 86400000) delete deja[k]; });
  save(LS.vus, deja);
  try {
    const reg = await navigator.serviceWorker.ready;
    const corps = nouvelles.map((a) => a.texte).join('\n');
    reg.showNotification('Espace Volazato', { body: corps, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'volazato' });
  } catch (e) { /* notifications non disponibles */ }
}

/* ---------- File d'attente et synchronisation ---------- */
function ajouter(type, data, libelle) {
  file.push({ id: uid(), role: actif, type, data, libelle, cree: new Date().toISOString(), erreur: '' });
  save(LS.file, file);
  majBouton();
  toast(navigator.onLine ? 'Enregistré ✔ Envoi au Sheet…' : 'Enregistré sur l\'appareil ✔ Envoi dès que la connexion revient.');
  synchroniser();
}

async function api(p, action, extra) {
  const res = await fetch(cfg.url, {
    method: 'POST',
    body: JSON.stringify(Object.assign({ action, code: p.code, auteur: p.nom }, extra || {}))
  });
  const j = await res.json();
  if (!j.ok) throw new Error(j.error || 'Erreur du serveur');
  return j;
}

async function synchroniser(manuel) {
  if (!cfg || enCours) return;
  if (!navigator.onLine) { if (manuel) toast('Pas de connexion. Les saisies restent sur l\'appareil.'); majBouton(); return; }
  enCours = true; majBouton();
  try {
    // Les saisies de chaque profil partent avec le code de ce profil, même si un autre profil est ouvert.
    for (const r of Object.keys(cfg.profils)) {
      const p = cfg.profils[r];
      const lot = file.filter((o) => o.role === r && !o.erreur).slice(0, 40);
      if (!lot.length && r !== actif) continue;
      const j = lot.length
        ? await api(p, 'sync', { ops: lot.map((o) => ({ id: o.id, type: o.type, data: o.data, libelle: o.libelle, cree: o.cree })) })
        : await api(p, 'ref');
      if (j.resultats) {
        const ok = new Set(j.resultats.filter((x) => x.ok).map((x) => x.id));
        const ko = {};
        j.resultats.filter((x) => !x.ok).forEach((x) => { ko[x.id] = x.error; });
        const envoyes = file.filter((o) => ok.has(o.id));
        hist = envoyes.map((o) => ({ role: o.role, libelle: o.libelle, quand: new Date().toISOString() })).concat(hist).slice(0, 60);
        file = file.filter((o) => !ok.has(o.id)).map((o) => Object.assign(o, { erreur: ko[o.id] || o.erreur }));
        save(LS.file, file); save(LS.hist, hist);
        if (envoyes.length && r === actif) toast(`${envoyes.length} saisie(s) envoyée(s) au Sheet ✔`);
      }
      if (j.ref) { save(LS.ref(r), j.ref); if (r === actif) ref = j.ref; }
    }
    derniereErreur = '';
  } catch (e) {
    derniereErreur = e.message || String(e);
    if (manuel) toast('Envoi impossible : ' + derniereErreur);
  } finally {
    enCours = false;
    majBouton();
    if (actif && !document.querySelector('form:focus-within')) afficher();
    notifier();
  }
}

function reessayer() { file.forEach((o) => { o.erreur = ''; }); save(LS.file, file); synchroniser(true); }

function majBouton() {
  const b = $('#syncBtn'), dot = $('#netDot'), lab = $('#syncLabel');
  if (!b) return;
  b.classList.toggle('busy', enCours);
  dot.className = 'dot ' + (navigator.onLine ? 'on' : 'off');
  const n = file.length;
  lab.textContent = enCours ? 'Envoi…' : (n ? `${n} en attente` : (navigator.onLine ? 'À jour' : 'Hors ligne'));
}

/* ---------- Verrouillage par PIN ---------- */
function ouvrir(r) {
  actif = r;
  ref = load(LS.ref(r), {});
  save('vz_session', { r, t: Date.now() });
  derniereActivite = Date.now();
  aller('accueil');
  synchroniser();
}

function verrouiller() {
  actif = null; ref = {};
  localStorage.removeItem('vz_session');
  aller('verrou');
}

['click', 'keydown', 'touchstart'].forEach((e) => document.addEventListener(e, () => {
  derniereActivite = Date.now();
  if (actif) save('vz_session', { r: actif, t: Date.now() });
}, { passive: true }));
setInterval(() => { if (actif && Date.now() - derniereActivite > VERROU_MINUTES * 60000) verrouiller(); }, 15000);

/* ---------- Formulaires ---------- */
function champ(f) {
  const id = 'f_' + f.n;
  const req = f.req ? 'required' : '';
  const val = f.v == null ? '' : f.v;
  let input;
  if (f.t === 'select') {
    const opts = (f.o || []).map((o) => {
      const v = typeof o === 'object' ? o.v : o, l = typeof o === 'object' ? o.l : o;
      return `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(l)}</option>`;
    }).join('');
    input = `<select id="${id}" name="${f.n}" ${req}>${f.vide ? `<option value="">${esc(f.vide)}</option>` : ''}${opts}</select>`;
  } else if (f.t === 'seg') {
    input = `<div class="seg">${f.o.map((o) => `<label><input type="radio" name="${f.n}" value="${esc(o)}" ${o === val ? 'checked' : ''} ${req}><span>${esc(o)}</span></label>`).join('')}</div>`;
  } else if (f.t === 'textarea') {
    input = `<textarea id="${id}" name="${f.n}" ${req} placeholder="${esc(f.ph || '')}">${esc(val)}</textarea>`;
  } else if (f.t === 'switch') {
    input = `<label class="switch"><input type="checkbox" id="${id}" name="${f.n}" value="oui" ${val === 'oui' ? 'checked' : ''}><span></span></label>`;
  } else {
    const list = f.liste ? `list="${id}_l"` : '';
    const dl = f.liste ? `<datalist id="${id}_l">${f.liste.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>` : '';
    let extra = f.t === 'number' ? 'inputmode="decimal" step="any" min="0"' : '';
    if (f.t === 'pin') extra = 'inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" autocomplete="off"';
    const type = f.t === 'pin' ? 'password' : (f.t || 'text');
    input = `<input id="${id}" name="${f.n}" type="${type}" value="${esc(val)}" ${req} ${list} ${extra} ${f.ro ? 'readonly' : ''} placeholder="${esc(f.ph || '')}">${dl}`;
  }
  const cls = f.t === 'switch' ? 'f f-switch' : 'f';
  return `<div class="${cls}"><label for="${id}">${esc(f.l)}${f.req ? ' *' : ''}</label>${input}${f.aide ? `<p class="hint aide">${esc(f.aide)}</p>` : ''}</div>`;
}

function formulaire(id, champs, bouton) {
  const html = champs.map((c) => {
    if (typeof c === 'string') return c;
    return Array.isArray(c) ? `<div class="row${c.length}">${c.map(champ).join('')}</div>` : champ(c);
  }).join('');
  return `<form id="${id}" autocomplete="off">${html}<button class="btn" type="submit">${esc(bouton)}</button></form>`;
}

function lire(form) {
  const o = {};
  new FormData(form).forEach((v, k) => { o[k] = typeof v === 'string' ? v.trim() : v; });
  form.querySelectorAll('input[type=checkbox]').forEach((c) => { o[c.name] = c.checked ? 'oui' : 'non'; });
  return o;
}

function surEnvoi(id, fn) {
  const f = document.getElementById(id);
  if (f) f.addEventListener('submit', (e) => { e.preventDefault(); fn(lire(f), f); });
}

function aller(v, p) { route = { v, p: p == null ? null : p }; afficher(); window.scrollTo(0, 0); }

/* ---------- Écrans ---------- */
const VUES = {};

VUES.config = () => `
  <h1>Bienvenue 👋</h1>
  <p class="hint">À faire une seule fois sur cet appareil, avec Internet. Rosia te donne l'adresse et le code d'accès.</p>
  ${formulaire('fConfig', [
    cfg && cfg.url ? '' : { n: 'url', l: 'Adresse de synchronisation (se termine par /exec)', t: 'url', req: true, ph: 'https://script.google.com/macros/s/…/exec' },
    { n: 'code', l: "Code d'accès", req: true, ph: 'REC-… ou DIR-…' },
    { n: 'nom', l: 'Ton prénom', req: true },
    [{ n: 'pin', l: 'Choisis un code PIN (4 à 6 chiffres)', t: 'pin', req: true }, { n: 'pin2', l: 'Confirme le PIN', t: 'pin', req: true }]
  ], 'Créer mon profil')}
  ${cfg && Object.keys(cfg.profils).length ? '<button class="btn ghost" data-go="verrou">← Retour</button>' : ''}`;

VUES.verrou = () => {
  const roles = Object.keys(cfg.profils);
  const choisi = route.p || (roles.length === 1 ? roles[0] : null);
  if (!choisi) {
    return `
      <div class="verrou">
        <h1>Qui utilise l'appli ?</h1>
        <div class="tiles">${roles.map((r) => `<button class="tile" data-profil="${r}"><div class="ico">${r === 'direction' ? '👩‍💼' : '🛎️'}</div><div class="t">${esc(cfg.profils[r].nom)}</div><div class="s">${nomProfil(r)}</div></button>`).join('')}</div>
        ${roles.length < 2 ? '<button class="btn ghost" data-go="config">+ Ajouter un profil sur cet appareil</button>' : ''}
      </div>`;
  }
  const p = cfg.profils[choisi];
  return `
    <div class="verrou">
      <div class="logo grand" role="img" aria-label="Logo Volazato"></div>
      <h1>${esc(p.nom)}</h1>
      <p class="hint">${nomProfil(choisi)} · entre ton code PIN</p>
      <form id="fPin" autocomplete="off">
        <input id="pinSaisie" type="password" inputmode="numeric" maxlength="6" pattern="[0-9]*" class="pin" autofocus required>
        <button class="btn" type="submit">Déverrouiller</button>
      </form>
      ${roles.length > 1 ? '<button class="btn ghost" data-go="verrou">Changer de profil</button>' : '<button class="btn ghost" data-go="config">+ Ajouter un profil sur cet appareil</button>'}
    </div>`;
};

VUES.accueil = () => {
  const d = donnees();
  const al = alertes(d);
  const impayes = d.contrats.filter((c) => c.reste > 0);
  let tete = `<h1>Bonjour ${esc(profil().nom)} 👋</h1>`, bas = '';
  if (estDirection() && d.mois) {
    const m = new Date().getMonth();
    const cm = d.mois[m] || {};
    const an = d.mois.reduce((a, x) => ({ r: a.r + x.revenus, d: a.d + x.depenses }), { r: 0, d: 0 });
    tete = `
      <h1>Tableau de bord</h1>
      <h2>${MOIS[m]}</h2>
      <div class="stats">
        <div class="stat"><div class="k">💚 Revenus</div><div class="v pos">${ar(cm.revenus)}</div></div>
        <div class="stat"><div class="k">🔴 Dépenses</div><div class="v neg">${ar(cm.depenses)}</div></div>
        <div class="stat"><div class="k">💰 Solde du mois</div><div class="v ${cm.solde >= 0 ? 'pos' : 'neg'}">${ar(cm.solde)}</div></div>
        <div class="stat"><div class="k">📝 Reste à encaisser</div><div class="v">${ar(impayes.reduce((a, c) => a + c.reste, 0))}</div></div>
      </div>`;
    bas = `
      <h2>Année</h2>
      <div class="card list">
        ${d.mois.filter((x) => x.revenus || x.depenses).map((x) => ligne(x.mois, `Revenus ${ar(x.revenus)} · Dépenses ${ar(x.depenses)}`, `<span class="v ${x.solde >= 0 ? 'pos' : 'neg'}">${ar(x.solde)}</span>`)).join('') || '<div class="empty">Aucune donnée.</div>'}
        ${ligne('Total', `Revenus ${ar(an.r)} · Dépenses ${ar(an.d)}`, `<b>${ar(an.r - an.d)}</b>`)}
      </div>
      ${(d.factures || []).length ? `<h2>Factures récurrentes</h2><div class="card list">${d.factures.map((f) => ligne(esc(f.nom), `${esc(f.montant)} · le ${esc(f.jour)}`, `<span class="pill ${/retard/i.test(f.statut) ? 'err' : /bient/i.test(f.statut) ? 'warn' : /pay/i.test(f.statut) ? 'ok' : ''}">${esc(f.statut)}</span>`)).join('')}</div>` : ''}`;
  }
  const actions = [
    ['stockForm', '📦', 'Mouvement de stock', 'Entrée ou sortie'],
    ['contratForm', '📝', 'Nouveau contrat', 'Location de salle'],
    ['paiementForm', '💳', 'Paiement client', 'Sur un contrat'],
    ['releveForm', '🔌', 'Relevé JIRAMA', 'kWh restants'],
    ['jiramaForm', '💡', 'Recharge JIRAMA', 'Montant + kWh']
  ];
  if (estDirection()) actions.unshift(['financeForm', '💰', 'Opération', 'Revenu ou dépense'], ['paie', '💵', 'Paie du mois', 'Fiches de paie'], ['controle', '🔎', 'Contrôle', 'Saisies de la réception']);
  return `
    ${tete}
    ${al.length ? `<div class="alertes">${al.map((a) => `<div class="alerte ${a.type}" ${a.go ? `data-go="${a.go}"` : ''}>${esc(a.texte)}</div>`).join('')}</div>` : ''}
    <h2>Saisir</h2>
    <div class="tiles">${actions.map((a) => `<button class="tile" data-go="${a[0]}"><div class="ico">${a[1]}</div><div class="t">${a[2]}</div><div class="s">${a[3]}</div></button>`).join('')}</div>
    ${blocAttente()}
    ${bas}
    ${impayes.length ? `<h2>Contrats avec reste à payer</h2><div class="card list">${impayes.slice(0, 8).map(ligneContrat).join('')}</div>` : ''}
    <h2>Appareil</h2>
    <div class="card">
      <p class="hint">Profil : <b>${nomProfil(actif)}</b> · ${esc(profil().nom)}<br>
      Données du Sheet reçues : ${ref.maj ? new Date(ref.maj).toLocaleString('fr-FR') : 'jamais'}<br>
      ${derniereErreur ? `<span style="color:var(--rouge)">Dernière erreur : ${esc(derniereErreur)}</span><br>` : ''}Version ${VERSION}</p>
      <div class="row2">
        <button class="btn sec" data-act="sync">Synchroniser</button>
        <button class="btn sec" data-go="notifs">🔔 Notifications</button>
      </div>
      <div class="row2">
        <button class="btn ghost" data-act="verrou">🔒 Verrouiller</button>
        <button class="btn ghost" data-act="deco">Retirer ce profil</button>
      </div>
    </div>`;
};

function blocAttente() {
  const miens = file.filter((o) => o.role === actif);
  const enAttente = miens.length ? `<h2>En attente d'envoi (${miens.length})</h2><div class="card list">${miens.map((o) => ligne(esc(o.libelle),
    `${dhFr(o.cree)}${o.erreur ? ` · <span style="color:var(--rouge)">${esc(o.erreur)}</span>` : ''}`,
    o.erreur ? `<button class="back" data-suppr="${o.id}">Supprimer</button>` : '<span class="pill warn">⏳</span>')).join('')}
    ${miens.some((o) => o.erreur) ? '<button class="btn sec" data-act="retry">Réessayer les saisies refusées</button>' : ''}</div>` : '';
  const h = hist.filter((x) => !x.role || x.role === actif);
  const envoyes = h.length ? `<h2>Mes derniers envois</h2><div class="card list">${h.slice(0, 6).map((x) => ligne(esc(x.libelle), dhFr(x.quand), '<span class="pill ok">✔</span>')).join('')}</div>` : '';
  return enAttente + envoyes;
}

/* Stock */
VUES.stock = () => {
  const d = donnees();
  const q = (route.p && route.p.q) || '';
  const items = d.stock.filter((s) => !q || s.nom.toLowerCase().includes(q.toLowerCase()));
  return `
    <h1>📦 Stock</h1>
    <button class="btn" data-go="stockForm">+ Entrée / Sortie</button>
    <h2>Stock actuel ${d.periodeStock ? '· ' + esc(d.periodeStock.trim()) : ''}</h2>
    <input class="search" id="qStock" type="search" placeholder="Chercher un produit…" value="${esc(q)}">
    <div class="card list cols">${items.map((s) => {
      const p = d.produits.find((x) => x.nom === s.nom) || {};
      const bas = p.seuil > 0 && s.qte < p.seuil;
      return ligne(esc(s.nom), `${p.id ? esc(p.id) + ' · ' : ''}seuil ${p.seuil || 0}${s.attente ? ' · ⏳ non envoyé' : ''}`, `<span class="pill ${bas ? 'err' : 'ok'}">${s.qte}</span>`);
    }).join('') || '<div class="empty">Aucun produit. Synchronise une première fois avec Internet.</div>'}</div>`;
};

VUES.stockForm = () => {
  const d = donnees();
  return `
    <button class="back" data-go="stock">← Stock</button>
    <h1>Mouvement de stock</h1>
    ${formulaire('fStock', [
      { n: 'mouvement', l: 'Mouvement', t: 'seg', o: ['Entrée', 'Sortie'], v: 'Sortie', req: true },
      { n: 'produit', l: 'Produit', t: 'select', vide: 'Choisir…', o: d.produits.map((p) => ({ v: p.id + '|' + p.nom, l: p.nom })), req: true },
      [{ n: 'quantite', l: 'Quantité', t: 'number', req: true }, { n: 'date', l: 'Date', t: 'date', v: aujourdHui(), req: true }],
      { n: 'qui', l: 'Qui ?', t: 'select', o: QUI_STOCK, v: estDirection() ? 'Gérant' : 'Employé' },
      { n: 'note', l: 'Note', t: 'textarea', ph: 'Ex. sortie pour le mariage du 12' }
    ], 'Enregistrer')}
    <p class="hint" id="stockInfo" style="margin-top:10px"></p>`;
};

/* JIRAMA : recharges + relevés de consommation */
function analyseCompteur(d, c) {
  const rl = d.releves.filter((r) => r.compteur === c.l).sort((a, b) => String(a.quand || a.date).localeCompare(String(b.quand || b.date)));
  const rc = (d.recharges[c.v] || []);
  const lignes = [];
  for (let i = rl.length - 1; i >= Math.max(1, rl.length - 6); i--) {
    const a = rl[i - 1], b = rl[i];
    const ta = new Date(a.quand || a.date).getTime(), tb = new Date(b.quand || b.date).getTime();
    const achete = rc.filter((x) => { const t = new Date(x.date).getTime(); return t > ta && t <= tb; }).reduce((s, x) => s + num(x.kwh), 0);
    const conso = a.kwh + achete - b.kwh;
    const jours = Math.max((tb - ta) / 86400000, 0.04);
    lignes.push({ b, conso, parJour: conso / jours, achete });
  }
  return { dernier: rl[rl.length - 1], lignes, recharges: rc.slice(-3).reverse() };
}

VUES.jirama = () => {
  const d = donnees();
  return `
    <h1>💡 JIRAMA</h1>
    <div class="row2"><button class="btn" data-go="releveForm">🔌 Relevé de consommation</button><button class="btn sec" data-go="jiramaForm">💡 Recharge</button></div>
    ${COMPTEURS.map((c) => {
      const a = analyseCompteur(d, c);
      return `<h2>${c.l}</h2><div class="card list">
        ${ligne('Dernier relevé', a.dernier ? `${dhFr(a.dernier.quand) || dFr(a.dernier.date)}${a.dernier.attente ? ' · ⏳' : ''}` : 'aucun', a.dernier ? `<b>${a.dernier.kwh} kWh</b>` : '')}
        ${a.lignes.map((x) => ligne(`Consommé : ${x.conso.toFixed(1)} kWh`, `jusqu'au ${dhFr(x.b.quand) || dFr(x.b.date)}${x.achete ? ` · recharge ${x.achete} kWh` : ''}`, `<span class="pill ${x.conso < 0 ? 'err' : ''}">${x.parJour.toFixed(1)} kWh/j</span>`)).join('')}
        ${a.recharges.map((x) => ligne(`Recharge ${x.kwh} kWh`, `${dFr(x.date)} · ${esc(x.mois || '')}${x.attente ? ' · ⏳' : ''}`, ar(num(x.montantVolazato) + num(x.montantTahina)))).join('')}
      </div>`;
    }).join('')}
    <p class="hint">Une consommation négative (en rouge) veut dire qu'un relevé ou une recharge est probablement mal saisi.</p>`;
};

VUES.releveForm = () => {
  const n = new Date();
  return `
  <button class="back" data-go="jirama">← JIRAMA</button>
  <h1>🔌 Relevé de consommation</h1>
  <p class="hint">Lis le nombre de kWh restants affiché sur le compteur.</p>
  ${formulaire('fReleve', [
    { n: 'compteur', l: 'Compteur', t: 'select', o: COMPTEURS, req: true },
    [{ n: 'date', l: 'Date', t: 'date', v: aujourdHui(), req: true }, { n: 'heure', l: 'Heure', t: 'time', v: `${pad(n.getHours())}:${pad(n.getMinutes())}` }],
    { n: 'kwh', l: 'kWh restants au compteur', t: 'number', req: true },
    { n: 'note', l: 'Note', t: 'textarea', ph: 'Ex. après le mariage de samedi' }
  ], 'Enregistrer le relevé')}`;
};

VUES.jiramaForm = () => `
  <button class="back" data-go="jirama">← JIRAMA</button>
  <h1>💡 Recharge JIRAMA</h1>
  <p class="hint">Une ligne par recharge, comme dans les onglets JIRAMA du Sheet.</p>
  ${formulaire('fJirama', [
    { n: 'compteur', l: 'Compteur', t: 'select', o: COMPTEURS, req: true },
    [{ n: 'date', l: 'Date', t: 'date', v: aujourdHui(), req: true }, { n: 'mois', l: 'Mois', t: 'select', o: MOIS_JIRAMA, v: MOIS_JIRAMA[new Date().getMonth()] }],
    [{ n: 'montantVolazato', l: 'Montant Volazato (Ar)', t: 'number' }, { n: 'montantTahina', l: 'Montant Tahina Confection (Ar)', t: 'number' }],
    [{ n: 'kwh', l: 'kWh achetés', t: 'number', req: true }, { n: 'reste', l: 'Reste conso (kWh)', t: 'number', aide: 'Ce qui restait au compteur avant la recharge' }]
  ], 'Enregistrer la recharge')}`;

/* Contrats et paiements */
function ligneContrat(c) {
  const pill = c.reste < 0 ? 'warn' : c.reste === 0 ? 'ok' : (num(c.paye) > 0 ? 'warn' : 'err');
  return ligne(esc(nomClient(c)), `${esc(c.evenement || 'Événement')} · ${esc(lieu(c))}${aPresta(c, 'Service traiteur') ? ' · 🍽️' : ''} · ${dFr(c.debut)} · ${esc(c.numero)}${c.attente ? ' · ⏳' : ''}`,
    `<div>${ar(c.total)}</div><span class="pill ${pill}">${c.reste > 0 ? 'reste ' + ar(c.reste) : c.reste < 0 ? 'à rendre ' + ar(-c.reste) : 'soldé'}</span>`, `data-contrat="${esc(c.numero)}"`);
}

VUES.clients = () => {
  const d = donnees();
  const q = (route.p && route.p.q) || '';
  const liste = d.contrats.filter((c) => !q || (nomClient(c) + ' ' + c.numero + ' ' + c.telephone).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => String(b.debut).localeCompare(String(a.debut)));
  return `
    <h1>📝 Contrats de location</h1>
    <div class="row2"><button class="btn" data-go="contratForm">+ Contrat</button><button class="btn sec" data-go="paiementForm">+ Paiement</button></div>
    <h2>Contrats</h2>
    <input class="search" id="qClients" type="search" placeholder="Chercher un client, un N°…" value="${esc(q)}">
    <div class="card list cols">${liste.map(ligneContrat).join('') || '<div class="empty">Aucun contrat pour l\'instant.</div>'}</div>`;
};

VUES.contrat = () => {
  const c = donnees().contrats.find((k) => k.numero === route.p);
  if (!c) return '<button class="back" data-go="clients">← Contrats</button><p class="empty">Contrat introuvable.</p>';
  const infos = [['N° contrat', c.numero], ['Contrat du', dFr(c.dateContrat)], ['Né(e) le / à', c.naissance], ['Adresse', c.adresse], ['N° Tél', c.telephone], ['Facebook', c.facebook],
    ['Prestations', listePrestations(c).join(', ')], ['Lieu', lieu(c)], ['Événement', c.evenement],
    ['Service traiteur', aPresta(c, 'Service traiteur') ? `${c.formule || ''}${(c.plats || []).length ? ' · ' + c.plats.map((x) => x.nom + (x.qte ? ' (' + x.qte + ')' : '')).join(', ') : ''}` : ''], ['Début', `${dFr(c.debut)}${c.heureDebut ? ' à ' + c.heureDebut : ''}`], ['Fin', `${dFr(c.fin)} à 19 h 00`]]
    .concat(LIGNES_CONTRAT.filter((l) => num(c[l[0]])).map((l) => [l[1], ar(c[l[0]])]))
    .concat(num(c.cautionDeduite) ? [['Caution déduite', '− ' + ar(c.cautionDeduite)]] : [])
    .concat([['TOTAL', ar(c.total)], ['Déjà payé', ar(c.paye)], [c.reste < 0 ? 'À rendre au client' : 'Reste à payer', ar(Math.abs(c.reste))], ['Statut', c.statut],
      ['Matériel', c.etatMateriel ? `${c.etatMateriel} (vérifié le ${dFr(c.cautionLe)})` : (num(c.caution) ? 'pas encore vérifié' : '')], ['Note', c.note]]);
  return `
    <button class="back" data-go="clients">← Contrats</button>
    <h1>${esc(nomClient(c))}</h1>
    <div class="card list">${infos.filter((x) => x[1]).map((x) => ligne(`<span class="b">${esc(x[0])}</span>`, '', `<span style="white-space:normal">${esc(x[1])}</span>`)).join('')}</div>
    <div class="row2">
      ${c.reste > 0 ? `<button class="btn" data-go="paiementForm" data-p="${esc(c.numero)}">💳 Paiement</button>` : ''}
      <button class="btn sec" data-go="contratDoc" data-p="${esc(c.numero)}">🖨️ Imprimer le contrat</button>
    </div>
    ${num(c.caution) ? `<button class="btn ${c.etatMateriel ? 'ghost' : 'sec'}" data-go="cautionForm" data-p="${esc(c.numero)}">🔍 ${c.etatMateriel ? 'Revoir' : 'Vérifier'} le matériel et la caution</button>` : ''}
    <button class="btn ghost" data-go="contratForm" data-p="${esc(c.numero)}">Modifier le contrat</button>`;
};

VUES.cautionForm = () => {
  const c = donnees().contrats.find((k) => k.numero === route.p);
  if (!c) return '<p class="empty">Contrat introuvable.</p>';
  const bon = c.etatMateriel !== 'Casse ou perte';
  return `
    <button class="back" data-go="contrat" data-p="${esc(c.numero)}">← ${esc(nomClient(c))}</button>
    <h1>🔍 Matériel et caution</h1>
    <p class="hint">Caution prévue au contrat : <b>${ar(c.caution)}</b>. Si tout le matériel est en bon état, sans casse ni perte, elle est déduite du total.</p>
    ${formulaire('fCaution', [
      { n: 'etat', l: 'État du matériel au retour', t: 'seg', o: ['Tout en bon état', 'Casse ou perte'], v: bon ? 'Tout en bon état' : 'Casse ou perte', req: true },
      [{ n: 'deduite', l: 'Caution déduite du total (Ar)', t: 'number', v: c.etatMateriel ? c.cautionDeduite : c.caution, aide: 'En cas de casse : mets ce qui reste à déduire (0 si rien)' }, { n: 'date', l: 'Date de vérification', t: 'date', v: aujourdHui(), req: true }],
      { n: 'note', l: 'Détail (casse, perte…)', t: 'textarea', ph: 'Ex. 3 verres cassés, 1 nappe tachée' },
      '<div class="card total-box"><div class="row3"><div><div class="hint m0">Nouveau total</div><b id="kTotal"></b></div><div><div class="hint m0">Déjà payé</div><b>' + ar(c.paye) + '</b></div><div><div class="hint m0" id="kLib"></div><b id="kReste"></b></div></div></div>',
      [{ n: 'rendu', l: 'Montant rendu au client maintenant (Ar)', t: 'number', aide: 'Laisse vide si tu ne rends rien maintenant' }, { n: 'compte', l: 'Rendu depuis', t: 'select', o: COMPTES }]
    ], 'Enregistrer la vérification')}`;
};

function nouveauNumero() {
  const d = new Date();
  return `C${String(d.getFullYear()).slice(2)}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
}

VUES.contratForm = () => {
  const d = donnees();
  const c = route.p ? d.contrats.find((k) => k.numero === route.p) : null;
  const v = (k, def) => (c && c[k] != null && c[k] !== '' ? c[k] : (def == null ? '' : def));
  const champs = [
    '<h2>Client</h2>',
    [{ n: 'numero', l: 'N° contrat', v: v('numero', nouveauNumero()), req: true, ro: !!c }, { n: 'dateContrat', l: 'Contrat de location du', t: 'date', v: v('dateContrat', aujourdHui()), req: true }],
    [{ n: 'nom', l: 'Nom', v: v('nom'), req: true }, { n: 'prenom', l: 'Prénom', v: v('prenom') }],
    { n: 'naissance', l: 'Date et lieu de naissance', v: v('naissance'), ph: 'Ex. 12/05/1994 à Antsirabe' },
    { n: 'adresse', l: 'Adresse', v: v('adresse') },
    [{ n: 'telephone', l: 'N° Tél', t: 'tel', v: v('telephone') }, { n: 'facebook', l: 'Contact Facebook', v: v('facebook') }],
    '<h2>Prestations</h2>',
    ...PRESTATIONS.map((p) => ({ n: p[0], l: p[1], t: 'switch', v: (c ? aPresta(c, p[1]) : p[0] === 'presSalle') ? 'oui' : 'non' })),
    '<div id="zoneSalle">',
    { n: 'salle', l: 'Salle réservée', t: 'select', vide: 'Choisir…', o: SALLES, v: v('salle'), aide: 'Obligatoire pour la location de salle et pour le service traiteur.' },
    '</div>',
    { n: 'evenement', l: 'Événement', v: v('evenement'), liste: ['Mariage', 'Fiançailles', 'Baptême', 'Communion', 'Anniversaire', 'Fête familiale'] },
    '<div id="zoneTraiteur"><h2>🍽️ Service traiteur</h2>',
    { n: 'formule', l: 'Formule', t: 'select', o: FORMULES, v: v('formule') },
    `<label>Plats commandés par le client</label><div id="plats">${((c && c.plats && c.plats.length) ? c.plats : [{}, {}]).map((x, i) => ligneHtmlPlat(i, x.nom, x.qte)).join('')}</div>
     <button type="button" class="btn ghost" id="ajoutPlat">+ Ajouter un plat</button></div>`,
    '<h2>Durée</h2>',
    [{ n: 'debut', l: 'La location débute le', t: 'date', v: v('debut'), req: true }, { n: 'heureDebut', l: 'à (heure)', t: 'time', v: v('heureDebut') }],
    { n: 'fin', l: 'Elle prend fin le (à 19 h 00)', t: 'date', v: v('fin'), req: true },
    '<h2>Montants (Ar)</h2>',
    ...LIGNES_CONTRAT.filter((l) => l[3].startsWith('pres')).flatMap((l) => [`<div id="zone_${l[0]}">`, { n: l[0], l: l[2], t: 'number', v: v(l[0]) }, '</div>']),
    '<p class="hint" id="salleIncluse">La location de la salle est incluse dans le tarif du service traiteur.</p>',
    '<h2>Options facultatives</h2>',
    ...LIGNES_CONTRAT.filter((l) => l[3] === 'option').flatMap((l) => ['<div class="option">',
      { n: 'opt_' + l[0], l: l[2], t: 'switch', v: num(v(l[0])) ? 'oui' : 'non', aide: l[4] },
      `<div class="opt-montant" id="m_${l[0]}">`, { n: l[0], l: 'Montant (Ar)', t: 'number', v: v(l[0]) }, '</div></div>']),
    '<h2>Autres montants</h2>',
    [{ n: 'locMateriel', l: 'Autre location de matériel', t: 'number', v: v('locMateriel') }, { n: 'caution', l: 'Caution', t: 'number', v: v('caution') }],
    { n: 'boissons', l: 'Commande boissons', t: 'number', v: v('boissons') },
    '<div class="card total-box"><div class="row2"><div><div class="hint m0">TOTAL</div><b id="cTotal"></b></div><div><div class="hint m0">Avance 50 %</div><b id="cAvance"></b></div></div></div>'
  ];
  if (!c) champs.push([{ n: 'acompte', l: 'Avance reçue maintenant (Ar)', t: 'number', aide: 'Laisse vide si rien n\'est payé' }, { n: 'compte', l: 'Reçue sur', t: 'select', o: COMPTES }]);
  champs.push({ n: 'faitA', l: 'Fait à', v: v('faitA', 'Antananarivo') }, { n: 'note', l: 'Note interne', t: 'textarea', v: v('note') });
  return `<button class="back" data-go="clients">← Contrats</button><h1>${c ? 'Modifier le contrat' : 'Nouveau contrat de location'}</h1>${formulaire('fContrat', champs, 'Enregistrer le contrat')}`;
};

VUES.contratDoc = () => {
  const c = donnees().contrats.find((k) => k.numero === route.p);
  if (!c) return '<p class="empty">Contrat introuvable.</p>';
  const v = (x) => esc(x || '') || '<span class="trou"></span>';
  return `
    <div class="noprint"><button class="back" data-go="contrat" data-p="${esc(c.numero)}">← Retour</button></div>
    <div class="doc">
      <img class="doc-logo" src="icons/logo.png" alt="Volazato"><h3 class="doc-titre">CONTRAT DE LOCATION DU ${dFr(c.dateContrat)}</h3>
      <p class="doc-num">N° ${esc(c.numero)}</p>
      <p>Nom : <b>${v(c.nom)}</b></p>
      <p>Prénom : <b>${v(c.prenom)}</b></p>
      <p>Date et lieu de Naissance : <b>${v(c.naissance)}</b></p>
      <p>Adresse : <b>${v(c.adresse)}</b></p>
      <p>N° Tél : <b>${v(c.telephone)}</b></p>
      <p>Contact Facebook : <b>${v(c.facebook)}</b></p>
      <h4>DESIGNATION DES LOCAUX</h4>
      <p>Prestations : <b>${esc(listePrestations(c).join(', '))}</b></p>
      <p>Les locaux concernés par la location incluent ${aPresta(c, 'Location salle') || (aPresta(c, 'Service traiteur') && c.salle) ? `la salle de réception <b>${v(c.salle)}</b>` : ''}${aPresta(c, 'Location terrasse') ? `${aPresta(c, 'Location salle') || c.salle ? ' et ' : ''}<b>la terrasse</b>` : ''} ainsi que les dépendances listées ci-contre : cuisine, WC.</p>
      <p>La salle est louée pour accueillir l'événement suivant : <b>${v(c.evenement)}</b></p>
      <h4>EQUIPEMENTS</h4>
      <p>Le matériel mis à disposition doit être rendu propre et en bon état de fonctionnement. Il fera l'objet d'un inventaire lors des états des lieux d'entrée et de sortie de la salle.</p>
      <h4>DUREE</h4>
      <p>La location débute le <b>${dFr(c.debut)}</b> à <b>${esc((c.heureDebut || '').replace(':', ' h ')) || '___ h ___'}</b>. Elle prend fin le <b>${dFr(c.fin)}</b> à 19 h 00.</p>
      <p>Le transfert de responsabilité s'effectue à la date et l'heure fixée ci-dessus.</p>
      <p>Le locataire est tenu de se présenter 15 minutes avant l'heure de début de location pour procéder à l'état des lieux d'entrée.</p>
      <p>La salle doit être vidée et rendue dans son état initial à la date et l'heure de fin de location fixée ci-dessus.</p>
      <p>Le locataire est tenu de rester 30 minutes après la fin de location pour procéder à l'état des lieux de sortie.</p>
      <h4>CONDITIONS</h4>
      <p>Une publication des photos de la célébration sera effectuée par l'Espace dans le cadre de la communication de son activité.</p>
      <table class="doc-table">
        ${LIGNES_CONTRAT.filter(([k, , , t]) => num(c[k]) || k === 'caution' || (t.startsWith('pres') && aPresta(c, (PRESTATIONS.find((p) => p[0] === t) || [])[1])))
          .map(([k, lib]) => `<tr><td>${lib}</td><td>${k === 'locSalle' && aPresta(c, 'Service traiteur') && !num(c[k]) ? 'incluse dans le service traiteur' : (num(c[k]) ? ar(c[k]) : '')}</td></tr>`).join('')}
        ${num(c.cautionDeduite) ? `<tr><td>CAUTION DÉDUITE (matériel en bon état)</td><td>− ${ar(c.cautionDeduite)}</td></tr>` : ''}
        <tr class="total"><td>TOTAL</td><td>${ar(c.total)}</td></tr>
      </table>
      <p>AVANCE 50% : <b>${num(c.paye) ? ar(c.paye) : ''}</b> <span class="hint">(50 % = ${ar(c.total / 2)})</span></p>
      <p>${c.reste < 0 ? 'À RENDRE AU CLIENT' : 'RESTE A PAYER'} : <b>${ar(Math.abs(c.reste))}</b></p>
      <p>Le présent contrat est établi en deux exemplaires, l'Espace et le Client reconnaissant avoir reçu chacun l'exemplaire qui leur revenait.</p>
      <p>La signature par les clients avec mention « Lu et Approuvé », accompagnée du paiement de l'avance 50%, vaut réservation effective pour les dates convenues mentionnées ci-avant.</p>
      <p>Fait à <b>${v(c.faitA)}</b>, le <b>${dFr(c.dateContrat)}</b></p>
      <div class="sig"><div>Le Responsable</div><div>Le Client</div></div>
    </div>
    ${aPresta(c, 'Service traiteur') ? `
    <div class="doc annexe">
      <img class="doc-logo" src="icons/logo.png" alt="Volazato"><h3 class="doc-titre">ANNEXE · BON DE COMMANDE SERVICE TRAITEUR</h3>
      <p class="doc-num">Joint au contrat de location N° ${esc(c.numero)} du ${dFr(c.dateContrat)}</p>
      <p>Client : <b>${esc(nomClient(c))}</b> · N° Tél : <b>${v(c.telephone)}</b></p>
      <p>Événement : <b>${v(c.evenement)}</b> le <b>${dFr(c.debut)}</b></p>
      <p>Salle réservée pour le service : <b>${v(c.salle)}</b></p>
      <p>Formule : <b>${v(c.formule)}</b></p>
      <table class="doc-table cadre"><tr><th>N°</th><th>Plat commandé</th><th>Quantité</th></tr>
        ${(c.plats || []).length ? c.plats.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.nom)}</td><td>${esc(x.qte || '')}</td></tr>`).join('') : '<tr><td></td><td><span class="trou"></span></td><td></td></tr>'}
      </table>
      <p>SERVICE TRAITEUR : <b>${num(c.traiteur) ? ar(c.traiteur) : ''}</b></p>
      <div class="sig"><div>Le Responsable</div><div>Le Client<br>(« Lu et approuvé »)</div></div>
    </div>` : ''}
    <button class="btn noprint" data-act="print">Imprimer / Enregistrer en PDF</button>`;
};

VUES.paiementForm = () => {
  const d = donnees();
  const ouverts = d.contrats.filter((c) => c.reste > 0 || c.numero === route.p);
  const sel = route.p || '';
  const c0 = ouverts.find((c) => c.numero === sel);
  return `
    <button class="back" data-go="clients">← Contrats</button>
    <h1>💳 Paiement client</h1>
    ${ouverts.length ? formulaire('fPaiement', [
      { n: 'numero', l: 'Contrat', t: 'select', vide: 'Choisir…', v: sel, req: true, o: ouverts.map((c) => ({ v: c.numero, l: `${nomClient(c)} · ${dFr(c.debut)} · reste ${ar(c.reste)}` })) },
      [{ n: 'montant', l: 'Montant reçu (Ar)', t: 'number', v: c0 ? c0.reste : '', req: true }, { n: 'date', l: 'Date', t: 'date', v: aujourdHui(), req: true }],
      { n: 'compte', l: 'Reçu sur', t: 'select', o: COMPTES },
      { n: 'note', l: 'Note', t: 'textarea', ph: 'N° de reçu, référence Mvola…' }
    ], 'Enregistrer le paiement') : '<p class="empty">Aucun contrat avec un reste à payer. Crée d\'abord le contrat.</p><button class="btn" data-go="contratForm">+ Nouveau contrat</button>'}
    <p class="hint" style="margin-top:10px">Le paiement s'ajoute aussi en 💚 REVENU dans l'onglet du mois.</p>`;
};

/* Finances (Direction) */
VUES.finances = () => `
  <h1>💰 Finances</h1>
  <button class="btn" data-go="financeForm">+ Nouvelle opération</button>
  ${blocAttente()}`;

VUES.financeForm = () => {
  const d = donnees();
  return `
    <button class="back" data-go="finances">← Finances</button>
    <h1>Nouvelle opération</h1>
    <p class="hint">Elle s'ajoute dans l'onglet du mois correspondant à la date.</p>
    ${formulaire('fFinance', [
      [{ n: 'type', l: 'Type', t: 'select', o: TYPES_FIN, v: '🔴 DÉPENSE', req: true }, { n: 'date', l: 'Date', t: 'date', v: aujourdHui(), req: true }],
      { n: 'description', l: 'Description', req: true },
      [{ n: 'montant', l: 'Montant (Ar)', t: 'number', req: true }, { n: 'categorie', l: 'Catégorie', t: 'select', o: d.categories, req: true }],
      [{ n: 'compte', l: 'Compte', t: 'select', o: COMPTES }, { n: 'qui', l: 'Qui ?', t: 'select', o: QUI_FIN }],
      { n: 'statut', l: 'Statut', t: 'select', o: STATUTS },
      { n: 'note', l: 'Note', t: 'textarea' }
    ], 'Enregistrer')}`;
};

/* Contrôle des saisies (Direction) */
VUES.controle = () => {
  const d = donnees();
  const f = (route.p && route.p.f) || 'Réception';
  const vu = load(LS.journalVu, '');
  const liste = d.journal.filter((j) => f === 'Tous' || j.profil === f);
  const jours = {};
  liste.forEach((j) => { const k = (j.recu || '').slice(0, 10); (jours[k] = jours[k] || []).push(j); });
  setTimeout(() => { if (d.journal[0]) save(LS.journalVu, d.journal[0].recu); }, 0);
  return `
    <h1>🔎 Contrôle des saisies</h1>
    <p class="hint">Tout ce qui a été envoyé au Sheet, par qui et quand. Aussi dans l'onglet « 🔎 Journal des saisies ».</p>
    <div class="seg filtre">${['Réception', 'Direction', 'Tous'].map((x) => `<label><input type="radio" name="fj" value="${x}" ${x === f ? 'checked' : ''}><span>${x}</span></label>`).join('')}</div>
    ${Object.keys(jours).map((k) => `<h2>${k ? new Date(k + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) : 'Sans date'} · ${jours[k].length}</h2>
      <div class="card list">${jours[k].map((j) => ligne(`${j.recu > vu ? '<span class="nouveau">nouveau</span> ' : ''}${esc(j.libelle || j.type)}`,
        `${esc(j.auteur)} (${esc(j.profil)}) · saisi ${dhFr(j.saisi)} · reçu ${dhFr(j.recu)}<br>${esc(j.ou)}`)).join('')}</div>`).join('') || '<p class="empty">Aucune saisie pour l\'instant.</p>'}`;
};

/* Notifications */
VUES.notifs = () => {
  const d = donnees();
  const n = d.notif;
  const perm = ('Notification' in window) ? Notification.permission : 'indisponible';
  const champs = [
    { n: 'stock', l: '📦 Stock sous le seuil d\'alerte', t: 'switch', v: n.stock },
    { n: 'jirama', l: '💡 Vérification de la consommation JIRAMA', t: 'switch', v: n.jirama },
    [{ n: 'jiramaSeuilKwh', l: 'Alerter sous (kWh restants)', t: 'number', v: n.jiramaSeuilKwh }, { n: 'jiramaJours', l: 'Rappel si pas de relevé depuis (jours)', t: 'number', v: n.jiramaJours }]
  ];
  if (estDirection()) {
    champs.unshift({ n: 'saisies', l: '📝 Nouvelles saisies de la réception', t: 'switch', v: n.saisies });
    champs.push({ n: 'email', l: '✉️ Recevoir aussi un e-mail chaque soir (19 h)', t: 'switch', v: n.email, aide: 'Résumé des saisies de la réception, du stock bas et des alertes JIRAMA, envoyé à l\'adresse Google du Sheet.' });
  }
  return `
    <button class="back" data-go="accueil">← Accueil</button>
    <h1>🔔 Notifications</h1>
    <div class="card"><p class="hint m0">Notifications sur cet appareil : <b>${perm === 'granted' ? 'autorisées ✔' : perm === 'denied' ? 'bloquées (à réactiver dans les réglages du navigateur)' : perm === 'indisponible' ? 'non prises en charge ici' : 'pas encore autorisées'}</b></p>
    ${perm === 'default' ? '<button class="btn sec" data-act="permNotif">Autoriser les notifications</button>' : ''}</div>
    ${formulaire('fNotif', champs, 'Enregistrer')}
    <p class="hint" style="margin-top:10px">Les alertes s'affichent quand l'appli est ouverte ou se synchronise.${estDirection() ? ' L\'e-mail du soir arrive même si personne n\'ouvre l\'appli.' : ''}</p>`;
};

/* Équipe et paie (Direction) */
VUES.equipe = () => {
  const d = donnees();
  return `
    <h1>👥 Équipe</h1>
    <div class="row2"><button class="btn" data-go="employeForm">+ Salarié</button><button class="btn sec" data-go="paie">💵 Paie du mois</button></div>
    <h2>Salariés</h2>
    <div class="card list cols">${d.equipe.map((e) => ligne(esc(e.nom), `${esc(e.poste)} · ${esc(e.contrat)}${e.anciennete ? ' · ' + esc(e.anciennete) : ''}${e.attente ? ' · ⏳' : ''}`,
      `<div>${ar(e.salaire)}</div><span class="pill ${e.statut === 'Sorti' ? '' : 'ok'}">${esc(e.statut || 'Actif')}</span>`, `data-go="employeForm" data-p="${esc(e.ligne || e.nom)}"`)).join('') || '<div class="empty">Aucun salarié dans l\'onglet Équipe.</div>'}</div>`;
};

VUES.employeForm = () => {
  const d = donnees();
  const e = route.p ? d.equipe.find((x) => String(x.ligne) === String(route.p) || x.nom === route.p) : null;
  const on = ['Oui', 'Non'];
  return `
    <button class="back" data-go="equipe">← Équipe</button>
    <h1>${e ? esc(e.nom) : 'Nouveau salarié'}</h1>
    ${formulaire('fEmploye', [
      [{ n: 'nom', l: 'Nom et prénoms', v: e && e.nom, req: true }, { n: 'cin', l: 'CIN', v: e && e.cin }],
      [{ n: 'poste', l: 'Poste occupé', v: e && e.poste }, { n: 'contrat', l: 'Type de contrat', t: 'select', o: ['CDI', 'CDD', 'Stage', 'Autre'], v: e && e.contrat }],
      [{ n: 'embauche', l: "Date d'embauche", t: 'date', v: e && e.embauche }, { n: 'finEssai', l: "Fin période d'essai", t: 'date', v: e && e.finEssai }],
      [{ n: 'finContrat', l: 'Fin de contrat (CDD/stage)', t: 'date', v: e && e.finContrat }, { n: 'salaire', l: 'Salaire de base (Ar)', t: 'number', v: e && e.salaire }],
      [{ n: 'telephone', l: 'Téléphone', t: 'tel', v: e && e.telephone }, { n: 'urgence', l: "Contact d'urgence", v: e && e.urgence }],
      [{ n: 'contratSigne', l: 'Contrat signé', t: 'select', o: on, v: e && e.contratSigne }, { n: 'pieceIdentite', l: "Pièce d'identité remise", t: 'select', o: on, v: e && e.pieceIdentite }],
      { n: 'statut', l: 'Statut', t: 'select', o: ['Actif', 'Sorti'], v: (e && e.statut) || 'Actif' },
      { n: 'remarques', l: 'Remarques', t: 'textarea', v: e && e.remarques }
    ], 'Enregistrer')}`;
};

function netFiche(x) {
  const brut = num(x.base) + num(x.hsHeures) * num(x.hsTaux) + num(x.primes) + num(x.transport) + num(x.repas) + num(x.autresGains);
  return brut - num(x.avance) - num(x.autresRetenues);
}

VUES.paie = () => {
  const d = donnees();
  const m = (route.p && route.p.mois) || MOIS[new Date().getMonth()];
  const lignes = d.paie.filter((p) => p.mois === m);
  return `
    <button class="back" data-go="equipe">← Équipe</button>
    <h1>💵 Paie</h1>
    <div class="f"><label for="moisPaie">Mois</label><select id="moisPaie">${MOIS.map((x) => `<option ${x === m ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
    <div class="card list cols">${lignes.map((p) => ligne(esc(p.nom), `Base ${ar(p.base)}${p.attente ? ' · ⏳' : ''}`,
      `<div><b>${ar(p.net || p.base)}</b></div><span class="pill ${p.paye === 'Oui' ? 'ok' : 'warn'}">${p.paye === 'Oui' ? 'Payé' : 'À payer'}</span>`, `data-paie="${esc(p.nom)}|${esc(m)}"`)).join('') || `<div class="empty">Aucune ligne de paie pour ${m}. Vérifie que les salariés sont bien dans l'onglet Équipe.</div>`}</div>`;
};

function bornesMois(mois, annee) {
  const i = MOIS.indexOf(mois);
  return { du: isoDate(new Date(annee, i, 1)), au: isoDate(new Date(annee, i + 1, 0)) };
}

VUES.paieForm = () => {
  const [nom, mois, brouillon] = route.p;
  const d = donnees();
  const annee = new Date().getFullYear();
  const e = d.equipe.find((x) => x.nom === nom) || {};
  const ligneP = d.paie.find((x) => x.nom === nom && x.mois === mois) || {};
  const f = d.fiches.find((x) => x.nom === nom && x.mois === mois && String(x.annee) === String(annee)) || {};
  const b = bornesMois(mois, annee);
  const p = Object.assign({ mois, annee, nom, cin: e.cin, poste: e.poste, embauche: e.embauche, contrat: e.contrat, base: ligneP.base || e.salaire,
    periodeDu: b.du, periodeAu: b.au, datePaiement: aujourdHui(), mode: 'Espèces', paye: ligneP.paye || 'Non', ficheRemise: ligneP.ficheRemise || 'Non' }, f, brouillon || {});
  return `
    <button class="back" data-go="paie" data-pm="${esc(mois)}">← Paie ${esc(mois)}</button>
    <h1>Fiche de paie · ${esc(nom)}</h1>
    ${formulaire('fPaie', [
      [{ n: 'mois', l: 'Fiche de paie du mois', t: 'select', o: MOIS, v: p.mois, req: true }, { n: 'annee', l: 'Année', t: 'number', v: p.annee, req: true }],
      '<h2>Salarié</h2>',
      [{ n: 'nomAffiche', l: 'Nom et prénoms', v: p.nomAffiche || p.nom, req: true }, { n: 'cin', l: 'CIN', v: p.cin }],
      [{ n: 'poste', l: 'Poste occupé', v: p.poste }, { n: 'embauche', l: "Date d'embauche", t: 'date', v: p.embauche }],
      { n: 'contrat', l: 'Type de contrat', v: p.contrat, liste: ['CDI', 'CDD', 'Stage'] },
      [{ n: 'periodeDu', l: 'Période de paie du', t: 'date', v: p.periodeDu }, { n: 'periodeAu', l: 'au', t: 'date', v: p.periodeAu }],
      '<h2>Rémunération (Ar)</h2>',
      { n: 'base', l: 'Salaire de base', t: 'number', v: p.base, req: true },
      [{ n: 'hsHeures', l: 'Heures sup. (soirs d\'événements) : heures', t: 'number', v: p.hsHeures || '' }, { n: 'hsTaux', l: '× taux par heure', t: 'number', v: p.hsTaux || '' }],
      [{ n: 'primes', l: 'Primes (assiduité, rendement…)', t: 'number', v: p.primes || '' }, { n: 'transport', l: 'Indemnité de transport', t: 'number', v: p.transport || '' }],
      [{ n: 'repas', l: 'Indemnité de repas', t: 'number', v: p.repas || '' }, { n: 'autresGains', l: 'Autres', t: 'number', v: p.autresGains || '' }],
      '<h2>Retenues (Ar)</h2>',
      [{ n: 'avance', l: 'Avance sur salaire', t: 'number', v: p.avance || '' }, { n: 'autresRetenues', l: 'Autres retenues', t: 'number', v: p.autresRetenues || '' }],
      '<div class="card total-box"><div class="row3"><div><div class="hint m0">Brut</div><b id="pBrut"></b></div><div><div class="hint m0">Retenues</div><b id="pRet"></b></div><div><div class="hint m0">Net à payer</div><b id="pNet"></b></div></div></div>',
      '<h2>Paiement</h2>',
      [{ n: 'mode', l: 'Mode de paiement', t: 'select', o: MODES_PAIE, v: p.mode }, { n: 'datePaiement', l: 'Date de paiement', t: 'date', v: p.datePaiement }],
      [{ n: 'paye', l: 'Payé ?', t: 'select', o: ['Non', 'Oui'], v: p.paye }, { n: 'ficheRemise', l: 'Fiche remise ?', t: 'select', o: ['Non', 'Oui'], v: p.ficheRemise }],
      { n: 'remarques', l: 'Remarques', t: 'textarea', v: p.remarques }
    ], 'Enregistrer dans le Sheet')}
    <button class="btn sec" id="voirFiche" type="button">🧾 Voir / imprimer la fiche de paie</button>`;
};

VUES.fiche = () => {
  const p = route.p;
  const hs = num(p.hsHeures) * num(p.hsTaux);
  const brut = num(p.base) + hs + num(p.primes) + num(p.transport) + num(p.repas) + num(p.autresGains);
  const ret = num(p.avance) + num(p.autresRetenues);
  const m = (x) => (num(x) ? ar(x).replace(' Ar', '') : '');
  return `
    <div class="noprint"><button class="back" data-retour-paie="1">← Retour</button></div>
    <div class="doc fiche">
      <img class="doc-logo" src="icons/logo.png" alt="Volazato"><h3 class="doc-titre">Fiche de paie ${esc(String(p.mois).toUpperCase())} ${esc(p.annee)}</h3>
      <div class="deux">
        <table class="doc-table cadre"><tr><th colspan="2">Employeur</th></tr>
          <tr><td>Raison sociale</td><td>${EMPLOYEUR.nom}</td></tr><tr><td>Adresse</td><td>${EMPLOYEUR.adresse}</td></tr><tr><td>Contact</td><td>${EMPLOYEUR.contact}</td></tr></table>
        <table class="doc-table cadre"><tr><th colspan="2">Salarié</th></tr>
          <tr><td>Nom et prénoms</td><td>${esc(p.nomAffiche || p.nom)}</td></tr><tr><td>CIN</td><td>${esc(p.cin || '')}</td></tr>
          <tr><td>Poste occupé</td><td>${esc(p.poste || '')}</td></tr><tr><td>Date d'embauche</td><td>${dFr(p.embauche)}</td></tr>
          <tr><td>Type de contrat</td><td>${esc(p.contrat || '')}</td></tr></table>
      </div>
      <p>Période de paie du <b>${dFr(p.periodeDu)}</b> au <b>${dFr(p.periodeAu)}</b></p>
      <table class="doc-table cadre"><tr><th>Rémunération · Désignation</th><th>Base / Taux</th><th>Montant (Ar)</th></tr>
        <tr><td>Salaire de base</td><td></td><td>${m(p.base)}</td></tr>
        <tr><td>Heures supplémentaires (soirs d'événements)</td><td>${num(p.hsHeures) ? `${p.hsHeures} h × ${m(p.hsTaux)}` : ''}</td><td>${m(hs)}</td></tr>
        <tr><td>Primes (assiduité, rendement…)</td><td></td><td>${m(p.primes)}</td></tr>
        <tr><td>Indemnité de transport</td><td></td><td>${m(p.transport)}</td></tr>
        <tr><td>Indemnité de repas</td><td></td><td>${m(p.repas)}</td></tr>
        <tr><td>Autres</td><td></td><td>${m(p.autresGains)}</td></tr>
        <tr class="total"><td>SALAIRE BRUT</td><td></td><td>${m(brut)}</td></tr></table>
      <table class="doc-table cadre"><tr><th>Retenues · Désignation</th><th>Taux</th><th>Part salarié (Ar)</th><th>Part employeur (Ar)</th></tr>
        <tr><td>Avance sur salaire</td><td>–</td><td>${m(p.avance)}</td><td>–</td></tr>
        <tr><td>Autres retenues</td><td>–</td><td>${m(p.autresRetenues)}</td><td>–</td></tr>
        <tr class="total"><td>TOTAL RETENUES</td><td></td><td>${m(ret)}</td><td></td></tr></table>
      <table class="doc-table cadre net"><tr class="total"><td>NET À PAYER (Ar)</td><td>${ar(brut - ret).replace(' Ar', '')}</td></tr></table>
      <p>Mode de paiement : <b>${esc(p.mode || '')}</b></p>
      <p>Date de paiement : <b>${dFr(p.datePaiement)}</b></p>
      <div class="sig"><div>Signature<br>Employeur</div><div>Salarié<br>(« lu et approuvé »)</div></div>
      <p class="doc-pied">Espace Volazato · Fête réussie, souvenirs inoubliables</p>
    </div>
    <button class="btn noprint" data-act="print">Imprimer / Enregistrer en PDF</button>`;
};

/* ---------- Navigation ---------- */
function onglets() {
  if (!actif) return [];
  const base = [['accueil', '🏠', 'Accueil']];
  if (estDirection()) return base.concat([['finances', '💰', 'Finances'], ['stock', '📦', 'Stock'], ['clients', '📝', 'Clients'], ['jirama', '💡', 'JIRAMA'], ['equipe', '👥', 'Équipe'], ['controle', '🔎', 'Contrôle']]);
  return base.concat([['stock', '📦', 'Stock'], ['clients', '📝', 'Clients'], ['jirama', '💡', 'JIRAMA']]);
}

const PARENT = { cautionForm: 'clients', stockForm: 'stock', contratForm: 'clients', paiementForm: 'clients', contrat: 'clients', contratDoc: 'clients', financeForm: 'finances',
  employeForm: 'equipe', paie: 'equipe', paieForm: 'equipe', fiche: 'equipe', releveForm: 'jirama', jiramaForm: 'jirama', notifs: 'accueil' };
const DIRECTION_SEULE = ['finances', 'financeForm', 'equipe', 'employeForm', 'paie', 'paieForm', 'fiche', 'controle'];
const SANS_PROFIL = ['config', 'verrou'];

function afficher() {
  if (!cfg || !Object.keys(cfg.profils || {}).length) { if (route.v !== 'config') route = { v: 'config', p: null }; }
  else if (!actif && !SANS_PROFIL.includes(route.v)) route = { v: 'verrou', p: null };
  if (actif && DIRECTION_SEULE.includes(route.v) && !estDirection()) route = { v: 'accueil', p: null };
  document.body.classList.toggle('verrouille', !actif);
  $('#who').textContent = actif ? nomProfil(actif) + ' · ' + profil().nom : 'Gestion';
  $('#lockBtn').hidden = !actif;
  const act = PARENT[route.v] || route.v;
  $('#tabs').innerHTML = onglets().map((o) => `<button class="${o[0] === act ? 'on' : ''}" data-go="${o[0]}"><span class="i">${o[1]}</span>${o[2]}</button>`).join('');
  $('#view').innerHTML = VUES[route.v]();
  brancher();
  majBouton();
}

function brancher() {
  document.querySelectorAll('[data-go]').forEach((el) => el.addEventListener('click', () => {
    const p = el.dataset.pm ? { mois: el.dataset.pm } : (el.dataset.p || null);
    aller(el.dataset.go, p);
  }));
  document.querySelectorAll('[data-contrat]').forEach((el) => el.addEventListener('click', () => aller('contrat', el.dataset.contrat)));
  document.querySelectorAll('[data-profil]').forEach((el) => el.addEventListener('click', () => aller('verrou', el.dataset.profil)));
  document.querySelectorAll('[data-paie]').forEach((el) => el.addEventListener('click', () => {
    const [nom, mois] = el.dataset.paie.split('|'); aller('paieForm', [nom, mois]);
  }));
  document.querySelectorAll('[data-suppr]').forEach((el) => el.addEventListener('click', () => {
    if (!confirm('Supprimer cette saisie refusée ? Elle ne sera pas envoyée.')) return;
    file = file.filter((o) => o.id !== el.dataset.suppr); save(LS.file, file); afficher();
  }));
  document.querySelectorAll('input[name=fj]').forEach((el) => el.addEventListener('change', () => aller('controle', { f: el.value })));
  const act = (a, fn) => document.querySelectorAll(`[data-act="${a}"]`).forEach((el) => el.addEventListener('click', fn));
  act('sync', () => synchroniser(true));
  act('retry', reessayer);
  act('print', () => window.print());
  act('verrou', verrouiller);
  act('permNotif', async () => { await Notification.requestPermission(); afficher(); notifier(); });
  act('deco', () => {
    const n = file.filter((o) => o.role === actif).length;
    if (n && !confirm(`${n} saisie(s) pas encore envoyée(s) seront perdues. Continuer ?`)) return;
    if (!confirm(`Retirer le profil ${nomProfil(actif)} de cet appareil ?`)) return;
    file = file.filter((o) => o.role !== actif); save(LS.file, file);
    localStorage.removeItem(LS.ref(actif));
    delete cfg.profils[actif]; save(LS.cfg, cfg);
    verrouiller();
  });
  const retour = document.querySelector('[data-retour-paie]');
  if (retour) retour.addEventListener('click', () => aller('paieForm', [route.p.nom, route.p.mois, route.p]));

  const recherche = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => {
      route.p = { q: el.value };
      const pos = el.selectionStart;
      afficher();
      const n = document.getElementById(id); n.focus(); n.setSelectionRange(pos, pos);
    });
  };
  recherche('qStock'); recherche('qClients');

  const mp = document.getElementById('moisPaie');
  if (mp) mp.addEventListener('change', () => aller('paie', { mois: mp.value }));

  surEnvoi('fConfig', async (o, f) => {
    if (!/^\d{4,6}$/.test(o.pin)) return toast('Le PIN doit faire 4 à 6 chiffres.');
    if (o.pin !== o.pin2) return toast('Les deux PIN ne sont pas identiques.');
    const btn = f.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Connexion…';
    const ancien = cfg;
    const tmp = { url: (cfg && cfg.url) || o.url, profils: Object.assign({}, (cfg && cfg.profils) || {}) };
    try {
      cfg = tmp;
      const j = await api({ code: o.code, nom: o.nom }, 'ping');
      if (tmp.profils[j.role] && !confirm(`Un profil ${nomProfil(j.role)} existe déjà sur cet appareil. Le remplacer ?`)) throw new Error('annulé');
      tmp.profils[j.role] = { nom: o.nom, code: o.code, pin: await hacher(o.pin, o.code) };
      save(LS.cfg, cfg);
      toast(`Profil ${nomProfil(j.role)} créé ✔`);
      ouvrir(j.role);
    } catch (e) {
      cfg = ancien;
      btn.disabled = false; btn.textContent = 'Créer mon profil';
      if (e.message !== 'annulé') toast('Connexion impossible : ' + (e.message || e));
    }
  });

  surEnvoi('fPin', async () => {
    const r = route.p || Object.keys(cfg.profils)[0];
    const p = cfg.profils[r];
    const pin = $('#pinSaisie').value;
    const essais = load('vz_essais', { n: 0, t: 0 });
    if (essais.n >= 5 && Date.now() - essais.t < 60000) return toast('Trop d\'essais. Attends une minute.');
    if (await hacher(pin, p.code) === p.pin) { save('vz_essais', { n: 0, t: 0 }); ouvrir(r); }
    else { save('vz_essais', { n: essais.n + 1, t: Date.now() }); $('#pinSaisie').value = ''; toast('PIN incorrect'); }
  });

  surEnvoi('fStock', (o) => {
    const [idProduit, nom] = o.produit.split('|');
    ajouter('stock', { date: o.date, idProduit, nom, mouvement: o.mouvement, quantite: num(o.quantite), qui: o.qui, note: o.note },
      `Stock · ${o.mouvement} ${o.quantite} × ${nom}`);
    aller('stock');
  });
  const fs = document.getElementById('fStock');
  if (fs) {
    const info = () => {
      const v = fs.produit.value.split('|')[1];
      const s = donnees().stock.find((x) => x.nom === v);
      $('#stockInfo').textContent = v ? `Stock actuel : ${s ? s.qte : 0}` : '';
    };
    fs.produit.addEventListener('change', info); info();
  }

  const nomCompteur = (v) => (COMPTEURS.find((c) => c.v === v) || {}).l;
  surEnvoi('fJirama', (o) => {
    ajouter('jirama', o, `JIRAMA recharge · ${nomCompteur(o.compteur)} · ${o.kwh} kWh`);
    aller('jirama');
  });
  surEnvoi('fReleve', (o) => {
    ajouter('releve', o, `JIRAMA relevé · ${nomCompteur(o.compteur)} · ${o.kwh} kWh restants`);
    aller('jirama');
  });

  const fc = document.getElementById('fContrat');
  if (fc) {
    const zones = () => {
      const o = lire(fc);
      const besoinSalle = o.presSalle === 'oui' || o.presTraiteur === 'oui';
      $('#zoneSalle').hidden = !besoinSalle;
      fc.salle.required = besoinSalle;
      $('#zoneTraiteur').hidden = o.presTraiteur !== 'oui';
      LIGNES_CONTRAT.forEach(([k, , , t]) => {
        const z = t === 'option' ? $('#m_' + k) : (t.startsWith('pres') ? $('#zone_' + k) : null);
        if (!z) return;
        z.hidden = t === 'option' ? o['opt_' + k] !== 'oui' : (o[t] !== 'oui' || (k === 'locSalle' && o.presTraiteur === 'oui'));
      });
      $('#salleIncluse').hidden = !(o.presTraiteur === 'oui');
    };
    fc.addEventListener('change', zones); zones();
    const plats = $('#plats');
    plats.addEventListener('click', (e) => { if (e.target.classList.contains('suppr-plat')) e.target.closest('.plat').remove(); });
    $('#ajoutPlat').addEventListener('click', () => {
      const i = Date.now();
      plats.insertAdjacentHTML('beforeend', ligneHtmlPlat(i, '', ''));
      plats.querySelector(`[name="platNom_${i}"]`).focus();
    });
    const calc = () => { const t = totalContrat(nettoyerMontants(lire(fc))); $('#cTotal').textContent = ar(t); $('#cAvance').textContent = ar(t / 2); };
    fc.addEventListener('input', calc); calc();
  }
  surEnvoi('fContrat', (o) => {
    const pres = PRESTATIONS.filter((p) => o[p[0]] === 'oui').map((p) => p[1]);
    if (!pres.length) return toast('Choisis au moins une prestation.');
    if ((pres.includes('Location salle') || pres.includes('Service traiteur')) && !o.salle) return toast('Indique la salle réservée.');
    const plats = Object.keys(o).filter((k) => k.startsWith('platNom_') && o[k]).map((k) => ({ nom: o[k], qte: o['platQte_' + k.slice(8)] || '' }));
    const acompte = num(o.acompte);
    const data = nettoyerMontants(o); delete data.acompte; delete data.compte;
    Object.keys(data).filter((k) => /^(plat(Nom|Qte)_|pres)/.test(k)).forEach((k) => delete data[k]);
    data.prestations = pres.join(', ');
    data.plats = pres.includes('Service traiteur') ? plats : [];
    if (!pres.includes('Service traiteur')) data.formule = '';
    if (!pres.includes('Location salle') && !pres.includes('Service traiteur')) data.salle = '';
    const client = nomClient(o);
    ajouter('contrat', data, `Contrat ${o.numero} · ${client} · ${pres.join(' + ')}${data.salle ? ' · ' + data.salle : ''} · ${ar(totalContrat(data))}`);
    if (acompte > 0) {
      ajouter('paiement', { numero: o.numero, client, date: o.dateContrat, montant: acompte, compte: o.compte, note: 'Avance à la signature' },
        `Paiement · ${client} · ${ar(acompte)}`);
    }
    aller('contrat', o.numero);
  });

  const fk = document.getElementById('fCaution');
  if (fk) {
    const c = donnees().contrats.find((k) => k.numero === route.p);
    const calc = (auto) => {
      const v = lire(fk);
      if (auto) fk.deduite.value = v.etat === 'Tout en bon état' ? num(c.caution) : 0;
      const tot = sommeContrat(c) - num(fk.deduite.value);
      const reste = tot - num(c.paye);
      $('#kTotal').textContent = ar(tot);
      $('#kLib').textContent = reste < 0 ? 'À rendre' : 'Reste à payer';
      $('#kReste').textContent = ar(Math.abs(reste));
      if (auto || !fk.rendu.dataset.touche) fk.rendu.value = reste < 0 ? -reste : '';
    };
    fk.querySelectorAll('input[name=etat]').forEach((r) => r.addEventListener('change', () => calc(true)));
    fk.deduite.addEventListener('input', () => calc(false));
    fk.rendu.addEventListener('input', () => { fk.rendu.dataset.touche = '1'; });
    calc(false);
    surEnvoi('fCaution', (o) => {
      ajouter('caution', { numero: c.numero, etat: o.etat, deduite: num(o.deduite), date: o.date, note: o.note },
        `Caution · ${nomClient(c)} · ${o.etat} · déduite ${ar(o.deduite)}`);
      if (num(o.rendu) > 0) {
        ajouter('paiement', { numero: c.numero, client: nomClient(c), date: o.date, montant: -num(o.rendu), compte: o.compte, note: 'Caution rendue au client' },
          `Caution rendue · ${nomClient(c)} · ${ar(o.rendu)}`);
      }
      aller('contrat', c.numero);
    });
  }

  surEnvoi('fPaiement', (o) => {
    const c = donnees().contrats.find((k) => k.numero === o.numero) || {};
    ajouter('paiement', { numero: o.numero, client: nomClient(c), date: o.date, montant: num(o.montant), compte: o.compte, note: o.note },
      `Paiement · ${nomClient(c) || o.numero} · ${ar(o.montant)}`);
    aller('contrat', o.numero);
  });

  surEnvoi('fFinance', (o) => {
    o.montant = num(o.montant);
    ajouter('finance', o, `${o.type.split(' ')[0]} ${o.description} · ${ar(o.montant)}`);
    aller('finances');
  });

  surEnvoi('fNotif', (o) => {
    save('vz_notif_' + actif, o);
    if (estDirection()) ajouter('reglages', o, 'Réglages des notifications');
    else toast('Réglages enregistrés ✔');
    if ('Notification' in window && Notification.permission === 'default' && Object.values(o).includes('oui')) Notification.requestPermission().then(notifier);
    aller('accueil');
  });

  surEnvoi('fEmploye', (o) => {
    const e = route.p ? donnees().equipe.find((x) => String(x.ligne) === String(route.p) || x.nom === route.p) : null;
    if (e && e.ligne) o.ligne = e.ligne;
    o.salaire = num(o.salaire);
    ajouter('equipe', o, `Équipe · ${o.nom}`);
    aller('equipe');
  });

  const fp = document.getElementById('fPaie');
  if (fp) {
    const [nom] = route.p;
    const calc = () => {
      const v = lire(fp);
      const brut = num(v.base) + num(v.hsHeures) * num(v.hsTaux) + num(v.primes) + num(v.transport) + num(v.repas) + num(v.autresGains);
      const ret = num(v.avance) + num(v.autresRetenues);
      $('#pBrut').textContent = ar(brut); $('#pRet').textContent = ar(ret); $('#pNet').textContent = ar(brut - ret);
    };
    fp.addEventListener('input', calc); calc();
    surEnvoi('fPaie', (o) => {
      const data = Object.assign({}, o, { nom });
      ['base', 'hsHeures', 'hsTaux', 'primes', 'transport', 'repas', 'autresGains', 'avance', 'autresRetenues', 'annee'].forEach((k) => { data[k] = num(o[k]); });
      ajouter('paie', data, `Paie · ${nom} · ${o.mois} ${o.annee} · net ${ar(netFiche(data))}`);
      aller('paie', { mois: o.mois });
    });
    $('#voirFiche').addEventListener('click', () => aller('fiche', Object.assign(lire(fp), { nom })));
  }
}

/* ---------- Démarrage ---------- */
window.addEventListener('online', () => { majBouton(); synchroniser(); });
window.addEventListener('offline', majBouton);
$('#syncBtn').addEventListener('click', () => synchroniser(true));
$('#lockBtn').addEventListener('click', verrouiller);
let cacheDepuis = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { cacheDepuis = Date.now(); return; }
  if (actif && cacheDepuis && Date.now() - cacheDepuis > 2 * 60000) verrouiller();
  synchroniser();
});
setInterval(() => { if (actif) synchroniser(); }, 5 * 60000);
setInterval(() => { if (file.some((o) => !o.erreur)) synchroniser(); }, 60000);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

afficher();
synchroniser();
