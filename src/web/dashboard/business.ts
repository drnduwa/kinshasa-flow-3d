/**
 * "How Kinshasa Flow makes money" on the investor dashboard.
 * Real figures come from the server (/api/business): token packs actually paid by Mobile Money.
 * The revenue lines, prices and 2027–2029 figures are the plan from the investor pitch deck v2 and the
 * financial forecast v2 (Prévisionnel Financier 2027–2029); they are shown as a forecast, never as sales.
 */
interface Business {
  payments: { provider: string; live: boolean };
  sales: { count: number; amount: number; currency: string; tokens: number; first: number | null; last: number | null;
    byPack: Array<{ pack: string; name: string; tokens: number; price: number; currency: string; sold: number }> };
  testPayments: number;
  tokens: { welcome: number; cost: { assistant: number; route: number }; earn: { report: number; reportsPerDay: number } };
  usage: { members: number; routesWeek: number; assistantWeek: number; reportsWeek: number };
}

/** From the pitch deck v2, slide 7, and the financial forecast v2 (USD). */
const PLAN = [
  { name: 'B2B Flottes (SaaS)', price: '$100 – $110 / véhicule / mois', y: [30_000, 108_000, 290_400], who: 'Brasseries, distributeurs, sécurité, transport du personnel, livraison', star: true },
  { name: 'Publicité hyperlocale', price: '$125 – $160 / campagne / mois', y: [18_000, 81_000, 211_200], who: 'Stations-service, banques, pharmacies, commerces sur les axes chargés' },
  { name: 'Abonnements & jetons (B2C)', price: '$2 – $2.50 / mois via Mobile Money', y: [7_200, 43_200, 150_000], who: 'Chauffeurs, motards, navetteurs' },
  { name: 'Licences données & API', price: '$1,000 – $1,500 / mois', y: [18_000, 60_000, 144_000], who: 'Hôtel de Ville, Cellule Infrastructures, bailleurs (BM, AFD, Enabel)' },
];
const TOTAL = [73_200, 292_200, 795_600], EBITDA = [-82_800, 46_200, 372_600];
const usd = (n: number) => (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('en-US');
const fc = (n: number) => n.toLocaleString('fr-FR') + ' FC';
const day = (t: number) => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Kinshasa' }).format(new Date(t));

export async function renderBusiness(el: HTMLElement) {
  let b: Business;
  try { b = await fetch('/api/business').then(r => r.json()); } catch { return; }
  const s = b.sales;
  el.innerHTML = `
  <h2>Comment Kinshasa Flow gagne de l’argent</h2>
  <div class="biz">
    <div class="bizcol">
      <div class="tag real">RÉEL · dans l’app aujourd’hui</div>
      <div class="big">${fc(s.amount)}</div>
      <div class="sub">${s.count} vente${s.count > 1 ? 's' : ''} de jetons payée${s.count > 1 ? 's' : ''} par Mobile Money${s.first ? ` · depuis le ${day(s.first)}` : ''}
        · ${b.payments.live ? 'paiements réels via OPTGateway (M-Pesa, Orange, Airtel, Afrimoney)' : 'paiements en mode test'}</div>
      <table class="mini">${s.byPack.map(p => `<tr><td>Pack ${p.name}</td><td>${p.tokens} jetons</td><td>${fc(p.price)}</td><td style="text-align:right"><b>${p.sold}</b> vendu${p.sold > 1 ? 's' : ''}</td></tr>`).join('')}</table>
      <h3>Ce que paient les jetons</h3>
      <div class="sub">Itinéraire avec trafic −${b.tokens.cost.route} · question à l’assistant IA −${b.tokens.cost.assistant} · ${b.tokens.welcome} jetons offerts à l’inscription ·
        +${b.tokens.earn.report} pour un signalement confirmé par un autre membre (max ${b.tokens.earn.reportsPerDay}/jour)</div>
      <h3>Usage des 7 derniers jours</h3>
      <div class="chips"><span><b>${b.usage.members}</b> membres</span><span><b>${b.usage.routesWeek}</b> itinéraires</span><span><b>${b.usage.assistantWeek}</b> questions IA</span><span><b>${b.usage.reportsWeek}</b> signalements</span></div>
      ${b.testPayments ? `<div class="sub" style="margin-top:8px">${b.testPayments} paiement(s) de test non comptés.</div>` : ''}
    </div>
    <div class="bizcol">
      <div class="tag plan">PLAN · 4 sources de revenus</div>
      ${PLAN.map(p => `<div class="stream${p.star ? ' star' : ''}"><b>${p.name}</b><span>${p.price}</span><div class="sub">${p.who}</div></div>`).join('')}
      <div class="stream star b2b"><b>L’offre B2B Flottes</b><div class="sub">Pour les entreprises qui font rouler des véhicules à Kinshasa : suivi des véhicules, trajets choisis selon le trafic en direct,
        alertes bouchons et incidents, rapport du temps et du carburant économisés. Essai gratuit de 14 jours sur 3 véhicules, puis abonnement par véhicule.
        Plan : 1 flotte pilote de 5 véhicules au T1 2027, 25 véhicules en moyenne en 2027.</div></div>
    </div>
  </div>
  <div class="tag plan" style="margin-top:14px">PRÉVISION · plan financier v2, pas des ventes réalisées</div>
  <table class="fc"><tr><th>Chiffre d’affaires (USD)</th><th>2027</th><th>2028</th><th>2029</th></tr>
    ${PLAN.map(p => `<tr><td>${p.name}</td>${p.y.map(v => `<td>${usd(v)}</td>`).join('')}</tr>`).join('')}
    <tr class="tot"><td>Total</td>${TOTAL.map(v => `<td>${usd(v)}</td>`).join('')}</tr>
    <tr><td>EBITDA</td>${EBITDA.map(v => `<td style="color:${v < 0 ? '#f87171' : '#4ade80'}">${usd(v)}</td>`).join('')}</tr></table>
  <div class="sub" style="margin-top:8px">Levée seed recherchée : $250,000. Seuil de rentabilité prévu au 1er semestre 2028 (mois 16). MAU visés : 50 000 fin 2027, 500 000 en 2029.</div>`;
}
