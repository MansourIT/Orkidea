import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Activity, Timesheet } from '../../../../shared/types';
import { STATUS_LABELS } from '../../../../shared/types';
import { monthDays, type HolidayRegion } from '../../../../shared/holidays';
import { formatMinutes, interventionMinutes, onCallTotals } from '../../../../shared/astreintes';

const ORCHID = rgb(0.42, 0.176, 0.482); // #6B2D7B (charte)
const INK = rgb(0.106, 0.122, 0.231); // #1B1F3B
const GREY = rgb(0.45, 0.47, 0.52);
const LINE = rgb(0.88, 0.89, 0.92);

const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const WEEKDAYS = ['', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

/** Helvetica standard = WinAnsi : on garde les caractères encodables (dont œ, guillemets, …), le reste devient « ? ». */
function safe(text: string): string {
  return text
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E -ÿŒœŠšŸŽž–—‘’‚“”„•…€™]/g, '?');
}

/** Tronque le texte (avec « … ») pour qu'il tienne dans la largeur donnée. */
function fit(text: string, width: number, f: PDFFont, size: number): string {
  let t = safe(text);
  if (f.widthOfTextAtSize(t, size) <= width) return t;
  while (t.length > 1 && f.widthOfTextAtSize(`${t}…`, size) > width) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** Découpe un texte en lignes de largeur maximale donnée. */
function wrap(text: string, width: number, f: PDFFont, size: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const word of safe(paragraph).split(' ')) {
      const candidate = line ? `${line} ${word}` : word;
      if (f.widthOfTextAtSize(candidate, size) <= width) line = candidate;
      else {
        if (line) lines.push(line);
        line = fit(word, width, f, size);
      }
    }
    lines.push(line);
  }
  return lines;
}

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

function fmtDays(n: number): string {
  return n.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + (n > 1 ? ' jours' : ' jour');
}

export async function renderTimesheetPdf(input: { consultant: string; timesheet: Timesheet; activities: Activity[]; region?: HolidayRegion }): Promise<Uint8Array> {
  const { consultant, timesheet: ts, activities } = input;
  const region = input.region ?? 'metropole';
  const doc = await PDFDocument.create();
  doc.setTitle(`CRA ${ts.month} – ${consultant}`);
  doc.setAuthor('Orkidea');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const acts = new Map(activities.map((a) => [a.id, a]));
  const days = new Map(monthDays(ts.month).map((d) => [d.date, d]));

  let page: PDFPage = doc.addPage([595.28, 841.89]);
  const M = 48;
  let y = 841.89 - M;

  const text = (t: string, x: number, size = 10, f: PDFFont = font, color = INK) => page.drawText(safe(t), { x, y, size, font: f, color });
  const ensure = (h: number) => {
    if (y - h < M + 20) {
      page = doc.addPage([595.28, 841.89]);
      y = 841.89 - M;
    }
  };
  const rule = () => page.drawLine({ start: { x: M, y: y - 4 }, end: { x: 595.28 - M, y: y - 4 }, thickness: 0.6, color: LINE });

  // En-tête
  text('ORKIDEA', M, 20, bold, ORCHID);
  text('Compte rendu d’activité', 595.28 - M - bold.widthOfTextAtSize('Compte rendu d’activité', 14), 14, bold);
  y -= 30;
  text(`Consultant : ${consultant}`, M, 11);
  text(`Période : ${monthLabel(ts.month)}`, 330, 11);
  y -= 16;
  text(`Statut : ${STATUS_LABELS[ts.status]}`, M, 10, font, GREY);
  text(`Jours ouvrés du mois : ${ts.workingDays}`, 330, 10, font, GREY);
  y -= 26;

  // Synthèse par activité
  const totals = new Map<string, number>();
  let worked = 0;
  let absent = 0;
  for (const e of ts.entries) {
    totals.set(e.activityId, (totals.get(e.activityId) ?? 0) + e.quantity);
    if (acts.get(e.activityId)?.kind === 'absence') absent += e.quantity;
    else worked += e.quantity;
  }
  text('Synthèse', M, 12, bold, ORCHID);
  y -= 18;
  text('Mission / client', M, 9, bold, GREY);
  text('Activité', 300, 9, bold, GREY);
  text('Jours', 480, 9, bold, GREY);
  y -= 14;
  for (const [id, qty] of totals) {
    const a = acts.get(id);
    ensure(14);
    rule();
    text(fit(a?.missionLabel ? `${a.missionLabel} – ${a.clientName ?? ''}` : 'Absence', 240, font, 10), M, 10);
    text(fit(a?.label ?? id, 170, font, 10), 300, 10);
    text(qty.toLocaleString('fr-FR'), 480, 10);
    y -= 14;
  }
  y -= 6;
  text(`Jours travaillés : ${fmtDays(worked)}`, M, 11, bold);
  text(`Absences : ${fmtDays(absent)}`, 300, 11, bold);
  y -= 28;

  // Détail jour par jour
  ensure(40);
  text('Détail', M, 12, bold, ORCHID);
  y -= 18;
  text('Date', M, 9, bold, GREY);
  text('Activité', 160, 9, bold, GREY);
  text('Jour(s)', 480, 9, bold, GREY);
  y -= 14;
  const sorted = [...ts.entries].sort((a, b) => a.date.localeCompare(b.date));
  for (const e of sorted) {
    ensure(14);
    const d = days.get(e.date);
    const a = acts.get(e.activityId);
    rule();
    text(`${WEEKDAYS[d?.weekday ?? 0]} ${e.date.split('-').reverse().join('/')}`, M, 9.5);
    text(fit(a ? (a.missionLabel ? `${a.missionLabel} · ${a.label}` : a.label) : e.activityId, 310, font, 9.5), 160, 9.5);
    text(e.quantity === 1 ? '1' : '0,5', 480, 9.5);
    y -= 14;
  }
  y -= 10;

  // Astreintes et interventions
  if (ts.onCall.length || ts.interventions.length) {
    const missionLabel = new Map(ts.onCallMissions.map((m) => [m.id, m.label]));
    const t = onCallTotals(ts.onCall, ts.interventions, region);
    ensure(60);
    text('Astreintes', M, 12, bold, ORCHID);
    y -= 18;
    text(`Jours d’astreinte : ${t.days}`, M, 10, bold);
    text(`Interventions : ${formatMinutes(t.minutes)}`, 200, 10, bold);
    text(`dont nuit ${formatMinutes(t.night)} · week-end ${formatMinutes(t.weekend)} · férié ${formatMinutes(t.holiday)}`, 330, 9, font, GREY);
    y -= 18;
    text('Date', M, 9, bold, GREY);
    text('Mission', 160, 9, bold, GREY);
    text('Intervention', 300, 9, bold, GREY);
    text('Durée', 480, 9, bold, GREY);
    y -= 14;
    const rows = [
      ...ts.onCall.map((d) => ({ date: d.date, missionId: d.missionId, detail: 'Astreinte', duration: '', key: `${d.date}0` })),
      ...ts.interventions.map((i) => ({
        date: i.date,
        missionId: i.missionId,
        detail: `${i.start} – ${i.end}${i.reason ? ` · ${i.reason}` : ''}`,
        duration: formatMinutes(interventionMinutes(i.start, i.end)),
        key: `${i.date}1${i.start}`,
      })),
    ].sort((x, z) => x.key.localeCompare(z.key));
    for (const r of rows) {
      ensure(14);
      const d = days.get(r.date);
      rule();
      text(`${WEEKDAYS[d?.weekday ?? 0]} ${r.date.split('-').reverse().join('/')}`, M, 9.5);
      text(fit(missionLabel.get(r.missionId) ?? r.missionId, 130, font, 9.5), 160, 9.5);
      text(fit(r.detail, 170, font, 9.5), 300, 9.5, font, r.duration ? INK : GREY);
      text(r.duration, 480, 9.5);
      y -= 14;
    }
    y -= 10;
  }

  // Validations client
  if (ts.validations.length) {
    ensure(30 + ts.validations.length * 14);
    text('Validation client', M, 12, bold, ORCHID);
    y -= 18;
    for (const v of ts.validations) {
      const label = v.status === 'VALIDE' ? 'Validé' : v.status === 'REJETE' ? 'Rejeté' : 'En attente';
      const when = v.decidedAt ? ` le ${new Date(v.decidedAt).toLocaleDateString('fr-FR')}` : '';
      text(fit(`${v.missionLabel} (${v.clientName}) : ${label}${when}`, 595.28 - 2 * M, font, 10), M, 10);
      y -= 14;
    }
    y -= 10;
  }

  if (ts.comment) {
    const lines = wrap(ts.comment, 595.28 - 2 * M, font, 10).slice(0, 25);
    ensure(30 + lines.length * 13);
    text('Commentaire', M, 12, bold, ORCHID);
    y -= 16;
    for (const line of lines) {
      ensure(13);
      text(line, M, 10);
      y -= 13;
    }
    y -= 11;
  }

  // Cadres de signature
  ensure(110);
  const boxW = (595.28 - 2 * M - 20) / 2;
  for (const [i, title] of ['Le consultant', 'Le client'].entries()) {
    const x = M + i * (boxW + 20);
    page.drawRectangle({ x, y: y - 80, width: boxW, height: 90, borderColor: LINE, borderWidth: 1 });
    page.drawText(title, { x: x + 10, y: y - 6, size: 10, font: bold, color: INK });
    page.drawText('Date et signature', { x: x + 10, y: y - 20, size: 8, font, color: GREY });
  }

  // Pied de page
  const pages = doc.getPages();
  pages.forEach((p, i) =>
    p.drawText(`Orkidea – CRA ${ts.month} – ${safe(consultant)} – page ${i + 1}/${pages.length}`, { x: M, y: 24, size: 8, font, color: GREY }),
  );
  return doc.save();
}

