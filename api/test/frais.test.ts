import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { Expense, ExpenseList } from '../../shared/frais';
import type { ApiError, InvoiceDetail, Timesheet } from '../../shared/types';
import { ADMIN, CONSULTANT, MONTH, call, json, login } from './helpers';

const BASE = `/api/expenses/${MONTH}`;
const train = { date: `${MONTH}-12`, category: 'TRANSPORT', description: 'Train Paris–Lyon', amountTtc: 120_00, vat: 20_00, missionId: 'm-beta', rebillable: true };
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

describe('notes de frais', () => {
  it('saisie, justificatif, consultation admin, verrouillage à la soumission, refacturation', async () => {
    const cookie = await login(CONSULTANT);
    expect((await json<ExpenseList>(await call(BASE, { cookie })))).toEqual({ month: MONTH, editable: true, expenses: [] });

    const bad = await call(BASE, { method: 'POST', cookie, body: { ...train, date: '2026-12-01', missionId: null } });
    expect(bad.status).toBe(400);
    expect((await json<ApiError>(bad)).details).toEqual(['La date doit être dans le mois du CRA', 'Choisissez la mission pour refacturer la dépense']);
    expect((await call(BASE, { method: 'POST', cookie, body: { ...train, missionId: 'm-inconnue' } })).status).toBe(400);

    const created = await call(BASE, { method: 'POST', cookie, body: train });
    expect(created.status).toBe(201);
    const e = await json<Expense>(created);
    expect(e).toMatchObject({ amountHt: 100_00, mission: 'Projet Beta', rebillable: true, receipt: null });
    const repas = await json<Expense>(await call(BASE, { method: 'POST', cookie, body: { ...train, category: 'REPAS', description: 'Déjeuner client', amountTtc: 25_00, vat: 0, missionId: null, rebillable: false } }));

    // Justificatif : type et taille contrôlés, puis consultation.
    expect((await call(`${BASE}/${e.id}/receipt?name=ticket.txt`, { method: 'PUT', cookie, raw: { data: jpeg, type: 'text/plain' } })).status).toBe(415);
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    expect((await call(`${BASE}/${e.id}/receipt`, { method: 'PUT', cookie, raw: { data: big, type: 'image/jpeg' } })).status).toBe(413);
    const up = await json<Expense>(await call(`${BASE}/${e.id}/receipt?name=billet%20train.jpg`, { method: 'PUT', cookie, raw: { data: jpeg, type: 'image/jpeg' } }));
    expect(up.receipt).toEqual({ name: 'billet train.jpg', type: 'image/jpeg', size: jpeg.byteLength });
    const file = await call(`${BASE}/${e.id}/receipt`, { cookie });
    expect(file.headers.get('content-type')).toBe('image/jpeg');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(jpeg);

    // Suppression d'une dépense : le justificatif part avec.
    expect((await call(`${BASE}/${repas.id}`, { method: 'DELETE', cookie })).status).toBe(200);

    // CRA soumis (mission Beta sans validation client → validé) : notes de frais figées.
    await call(`/api/timesheets/${MONTH}`, { method: 'PUT', cookie, body: { entries: ['2026-11-02', '2026-11-03'].map((date) => ({ date, activityId: 'a-beta-dev', quantity: 1 })) } });
    const ts = await json<Timesheet>(await call(`/api/timesheets/${MONTH}/submit`, { method: 'POST', cookie }));
    expect(ts.status).toBe('VALIDE');
    expect((await json<ExpenseList>(await call(BASE, { cookie }))).editable).toBe(false);
    expect((await call(BASE, { method: 'POST', cookie, body: train })).status).toBe(409);

    // Administration : liste et justificatif ; un consultant n'y a pas accès.
    const admin = await login(ADMIN);
    const tsId = (await env.DB.prepare('SELECT id FROM timesheets WHERE month = ?').bind(MONTH).first<{ id: string }>())!.id;
    const list = await json<Expense[]>(await call(`/api/admin/expenses/${tsId}`, { cookie: admin }));
    expect(list.map((x) => x.description)).toEqual(['Train Paris–Lyon']);
    expect((await call(`/api/admin/expenses/${tsId}/${e.id}/receipt`, { cookie: admin })).status).toBe(200);
    expect((await call(`/api/admin/expenses/${tsId}`, { cookie })).status).toBe(403);

    // Facture du mois : jours × TJM + frais refacturés au HT.
    const { id: invoiceId } = await json<{ id: string }>(await call('/api/admin/invoices', { method: 'POST', cookie: admin, body: { missionId: 'm-beta', month: MONTH } }));
    const invoice = await json<InvoiceDetail>(await call(`/api/admin/invoices/${invoiceId}`, { cookie: admin }));
    expect(invoice.lines.at(-1)).toEqual({ description: 'Frais refacturés – 12/11/2026 – Train Paris–Lyon', quantity: 1, unit: 'forfait', unitPrice: 100_00 });
    expect(invoice.totalHt).toBe(2 * 500_00 + 100_00);
  });
});
