import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { REQUEST_ACTION_LABELS } from '../../../../shared/arbitrage';
import type { CommitteeReport } from '../../../../shared/comite';
import { PROJECT_STATUS_LABELS, WEATHER_LABELS } from '../../../../shared/projets';
import { pdfSafe } from '../contracts/contract.pdf';
import { todayInParis } from '../../../../shared/dates';

// Charte Orkidea.
const ORCHID = rgb(0.42, 0.176, 0.482);
const INK = rgb(0.106, 0.122, 0.231);
const GREY = rgb(0.38, 0.34, 0.4);
const LINE = rgb(0.925, 0.898, 0.941);
const RED = rgb(0.62, 0.19, 0);
const SOFT = rgb(0.988, 0.945, 1);
const W = 841.89; // A4 paysage
const H = 595.28;
const M = 40;

const fr = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
const eur = (cents: number) => `${Math.round(cents / 100).toLocaleString('fr-FR').replace(/\s/g, ' ')} €`;

/** Synthèse du portefeuille pour le comité, en A4 paysage, aux couleurs d'Orkidea. */
export async function renderCommitteePdf(r: CommitteeReport, company: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const date = new Date(`${r.date}T00:00:00Z`);
  doc.setTitle(pdfSafe(`Synthèse du portefeuille – ${fr(r.date)}`));
  doc.setAuthor(pdfSafe(company));
  doc.setCreator('Orkidea CRA');
  doc.setProducer('Orkidea CRA');
  doc.setCreationDate(date);
  doc.setModificationDate(date);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;

  const text = (t: string, x: number, size = 9, f: PDFFont = font, color = INK) => page.drawText(pdfSafe(t), { x, y, size, font: f, color });
  const right = (t: string, xr: number, size = 9, f: PDFFont = font, color = INK) => {
    const s = pdfSafe(t);
    page.drawText(s, { x: xr - f.widthOfTextAtSize(s, size), y, size, font: f, color });
  };
  const fit = (t: string, width: number, f: PDFFont, size: number) => {
    let s = pdfSafe(t);
    while (s.length > 1 && f.widthOfTextAtSize(s, size) > width) s = s.slice(0, -2) + '…';
    return s;
  };
  const ensure = (needed: number) => {
    if (y - needed < M + 20) {
      page = doc.addPage([W, H]);
      y = H - M;
    }
  };
  const heading = (t: string) => {
    ensure(40);
    y -= 8;
    text(t, M, 12, bold, ORCHID);
    y -= 16;
  };

  // En-tête et indicateurs.
  text(company, M, 10, bold, ORCHID);
  right(`Édité le ${fr(r.date)}`, W - M, 9, font, GREY);
  y -= 22;
  text('Synthèse du portefeuille de projets', M, 18, bold);
  y -= 30;
  const over = r.totals.landing - r.totals.budget;
  const kpis: [string, string][] = [
    ['Projets en cours', String(r.totals.projects)],
    ['Budget', eur(r.totals.budget)],
    ['Consommé', `${eur(r.totals.real)}${r.totals.budget ? ` (${Math.round((r.totals.real / r.totals.budget) * 100)} %)` : ''}`],
    ['Atterrissage', `${eur(r.totals.landing)}${over > 0 ? ` (+${eur(over)})` : ''}`],
    ['Météo (soleil · nuages · orage)', `${r.weather.SOLEIL} · ${r.weather.NUAGES} · ${r.weather.ORAGE}`],
  ];
  const kw = (W - 2 * M - 4 * 8) / 5;
  kpis.forEach(([label, value], i) => {
    const x = M + i * (kw + 8);
    page.drawRectangle({ x, y: y - 26, width: kw, height: 40, color: SOFT, borderColor: LINE, borderWidth: 1 });
    page.drawText(pdfSafe(label), { x: x + 8, y: y + 2, size: 8, font, color: GREY });
    page.drawText(fit(value, kw - 16, bold, 11), { x: x + 8, y: y - 14, size: 11, font: bold, color: i === 3 && over > 0 ? RED : INK });
  });
  y -= 48;

  // Projets.
  heading('Projets en cours, les plus à risque d’abord');
  const cols = { name: M, client: M + 156, weather: M + 282, progress: M + 346, budget: M + 436, landing: M + 540, end: M + 606, alerts: M + 662 };
  const header = () => {
    page.drawRectangle({ x: M, y: y - 4, width: W - 2 * M, height: 16, color: SOFT });
    for (const [k, label] of Object.entries({ name: 'Projet', client: 'Client · chef de projet', weather: 'Météo', progress: 'Avancement', budget: 'Consommé', landing: 'Atterrissage', end: 'Fin', alerts: 'Alertes' })) {
      text(label, cols[k as keyof typeof cols] + (k === 'name' ? 6 : 0), 8, bold, GREY);
    }
    y -= 18;
  };
  header();
  for (const p of r.projects) {
    if (y < M + 40) {
      page = doc.addPage([W, H]);
      y = H - M;
      header();
    }
    const alert = p.alerts.some((a) => a.kind === 'DERIVE' || a.kind === 'DEPASSEMENT');
    text(fit(p.name, 146, bold, 9), cols.name + 6, 9, bold);
    text(fit([p.client, p.lead].filter(Boolean).join(' · ') || '—', 120, font, 8.5), cols.client, 8.5, font, GREY);
    text(WEATHER_LABELS[p.weather], cols.weather, 8.5, p.weather === 'ORAGE' ? bold : font, p.weather === 'ORAGE' ? RED : INK);
    text(`${p.progress} % · ${PROJECT_STATUS_LABELS[p.status]}`, cols.progress, 8.5);
    text(`${eur(p.real)} / ${eur(p.budget)}`, cols.budget, 8.5, font, alert ? RED : INK);
    text(eur(p.landing), cols.landing, 8.5, font, p.landing > p.budget && p.budget > 0 ? RED : INK);
    text(fr(p.endDate), cols.end, 8.5);
    text(fit(p.alerts.map((a) => ({ DERIVE: 'Dérive', DEPASSEMENT: 'Dépassement', TJM_MANQUANT: 'TJM manquant', HORS_BUDGET: 'Hors budget' })[a.kind]).join(', ') || '—', W - M - cols.alerts, font, 8.5), cols.alerts, 8.5, font, p.alerts.length ? RED : GREY);
    page.drawLine({ start: { x: M, y: y - 5 }, end: { x: W - M, y: y - 5 }, thickness: 0.5, color: LINE });
    y -= 16;
  }
  if (!r.projects.length) { text('Aucun projet en cours.', M + 6, 9, font, GREY); y -= 16; }

  // Jalons.
  heading(`Jalons en retard et des ${r.days} prochains jours`);
  for (const m of r.milestones) {
    ensure(16);
    text(fr(m.date), M + 6, 9, m.late ? bold : font, m.late ? RED : INK);
    text(fit(`${m.label} – ${m.project}${m.late ? ' (en retard)' : ''}`, W - 2 * M - 80, font, 9), M + 80, 9, font, m.late ? RED : INK);
    y -= 14;
  }
  if (!r.milestones.length) { text('Aucun jalon sur la période.', M + 6, 9, font, GREY); y -= 14; }

  // Demandes à arbitrer.
  heading('Demandes à arbitrer');
  for (const q of r.requests) {
    ensure(16);
    text(`${q.score}/100`, M + 6, 9, bold, ORCHID);
    text(fit(`${q.title}${q.client ? ` – ${q.client}` : ''}`, 420, font, 9), M + 60, 9);
    text(`valeur ${q.value} · urgence ${q.urgency} · risque ${q.risk}${q.estimatedBudget ? ` · ${eur(q.estimatedBudget)}` : ''}`, M + 490, 8.5, font, GREY);
    y -= 14;
  }
  if (!r.requests.length) { text('Aucune demande ouverte.', M + 6, 9, font, GREY); y -= 14; }

  // Décisions récentes.
  heading(`Décisions des ${r.days} derniers jours`);
  for (const d of r.decisions) {
    ensure(16);
    text(fr(todayInParis(new Date(d.createdAt))), M + 6, 9, font, GREY);
    text(fit(`${REQUEST_ACTION_LABELS[d.action]} : ${d.requestTitle}${d.note ? ` – ${d.note}` : ''}${d.actor ? ` (${d.actor})` : ''}`, W - 2 * M - 80, font, 9), M + 80, 9);
    y -= 14;
  }
  if (!r.decisions.length) { text('Aucune décision sur la période.', M + 6, 9, font, GREY); y -= 14; }

  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const s = pdfSafe(`${company} – synthèse du portefeuille du ${fr(r.date)} – page ${i + 1}/${pages.length}`);
    p.drawText(s, { x: (W - font.widthOfTextAtSize(s, 8)) / 2, y: 20, size: 8, font, color: GREY });
  });
  return doc.save({ useObjectStreams: false });
}
