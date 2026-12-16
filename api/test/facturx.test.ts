import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFArray, PDFDict, PDFName } from 'pdf-lib';
import { DEFAULT_COMPANY } from '../../shared/company';
import { DEFAULT_INVOICE_SETTINGS } from '../../shared/factures';
import type { InvoiceDetail, Timesheet } from '../../shared/types';
import { buildFacturXml, type FacturXData } from '../src/modules/invoices/facturx';
import { ADMIN, CONSULTANT, MONTH, call, json, login } from './helpers';

const BASE = '/api/admin/invoices';

/** Facture émise sur Projet Beta : CRA de novembre validé (3 jours à 500 €), vendeur et client complets. */
async function issuedInvoice(admin: string): Promise<InvoiceDetail> {
  await call('/api/admin/missions/m-beta', { method: 'PATCH', cookie: admin, body: { purchaseOrder: 'PO-2026-42', paymentTermsDays: 45 } });
  const cookie = await login(CONSULTANT);
  await call(`/api/timesheets/${MONTH}`, { method: 'PUT', cookie, body: { entries: ['2026-11-02', '2026-11-03', '2026-11-04'].map((date) => ({ date, activityId: 'a-beta-dev', quantity: 1 })) } });
  expect((await json<Timesheet>(await call(`/api/timesheets/${MONTH}/submit`, { method: 'POST', cookie }))).status).toBe('VALIDE');
  await call('/api/admin/company', {
    method: 'PUT',
    cookie: admin,
    body: { ...DEFAULT_COMPANY, capital: '1 000 €', siret: '98765432100019', rcs: 'Paris', vatNumber: 'FR12987654321', address: '1 avenue des Orchidées', postalCode: '75008', city: 'Paris' },
  });
  await call(`${BASE}/settings`, { method: 'PUT', cookie: admin, body: { ...DEFAULT_INVOICE_SETTINGS, iban: 'FR76 3000 6000 0112 3456 7890 189', bic: 'AGRIFRPP' } });
  await call('/api/admin/clients/c-beta', { method: 'PATCH', cookie: admin, body: { siret: '22222222200015', address: '2 rue B & fils', postalCode: '44000', city: 'Nantes', vatNumber: 'FR22222222222' } });
  const { id } = await json<{ id: string }>(await call(BASE, { method: 'POST', cookie: admin, body: { missionId: 'm-beta', month: MONTH } }));
  const draft = await json<InvoiceDetail>(await call(`${BASE}/${id}`, { cookie: admin }));
  return json<InvoiceDetail>(await call(`${BASE}/${id}/issue`, { method: 'POST', cookie: admin, body: { baseUpdatedAt: draft.updatedAt } }));
}

/** XML bien formé : balises ouvrantes et fermantes appariées (contrôle structurel sans analyseur DOM). */
function assertWellFormed(xml: string): void {
  const stack: string[] = [];
  for (const m of xml.replace(/<\?[^>]*\?>/g, '').matchAll(/<(\/?)([A-Za-z][\w:.-]*)[^>]*?(\/?)>/g)) {
    const [, close, name, selfClosing] = m;
    if (selfClosing) continue;
    if (close) expect(stack.pop()).toBe(name);
    else stack.push(name);
  }
  expect(stack).toEqual([]);
}

const tagValue = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<ram:${name}(?: [^>]*)?>([^<]*)</ram:${name}>`, 'g'))].map((m) => m[1]);

describe('Factur-X', () => {
  it('facture émise : XML CII EN 16931 complet et bien formé', async () => {
    const admin = await login(ADMIN);
    const inv = await issuedInvoice(admin);
    const res = await call(`${BASE}/${inv.id}/factur-x.xml`, { cookie: admin });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('FA-2026-0001-factur-x.xml');
    const xml = await res.text();
    assertWellFormed(xml);

    expect(xml).toContain('<ram:ID>urn:cen.eu:en16931:2017</ram:ID>');
    expect(tagValue(xml, 'TypeCode')).toEqual(expect.arrayContaining(['380', '58', 'VAT']));
    expect(xml).toContain('<udt:DateTimeString format="102">20261127</udt:DateTimeString>'); // émission
    expect(xml).toContain('<ram:DueDateDateTime><udt:DateTimeString format="102">20270111</udt:DateTimeString></ram:DueDateDateTime>'); // 45 jours
    expect(xml).toMatch(/<ram:StartDateTime><udt:DateTimeString format="102">20261101<.*<ram:EndDateTime><udt:DateTimeString format="102">20261130</s);

    // Parties : SIREN (schéma 0002), TVA (VA), adresse structurée, caractères spéciaux échappés.
    expect(xml).toContain('<ram:ID schemeID="0002">987654321</ram:ID>');
    expect(xml).toContain('<ram:ID schemeID="0002">222222222</ram:ID>');
    expect(xml).toContain('<ram:ID schemeID="VA">FR22222222222</ram:ID>');
    expect(tagValue(xml, 'LineOne')).toEqual(['1 avenue des Orchidées', '2 rue B &amp; fils']);
    expect(tagValue(xml, 'PostcodeCode')).toEqual(['75008', '44000']);
    expect(tagValue(xml, 'IssuerAssignedID')).toEqual(['PO-2026-42']);
    expect(tagValue(xml, 'IBANID')).toEqual(['FR7630006000011234567890189']);

    // Montants : 3 jours à 500 € HT, TVA 20 %.
    expect(xml).toContain('<ram:BilledQuantity unitCode="DAY">3</ram:BilledQuantity>');
    expect(tagValue(xml, 'ChargeAmount')).toEqual(['500.00']);
    expect(tagValue(xml, 'TaxBasisTotalAmount')).toEqual(['1500.00']);
    expect(xml).toContain('<ram:TaxTotalAmount currencyID="EUR">300.00</ram:TaxTotalAmount>');
    expect(tagValue(xml, 'GrandTotalAmount')).toEqual(['1800.00']);
    expect(tagValue(xml, 'DuePayableAmount')).toEqual(['1800.00']);
    expect(tagValue(xml, 'SubjectCode')).toEqual(['PMT', 'PMD', 'AAB']);
  });

  it('le XML est intégré au PDF émis (fichier associé « Alternative » et métadonnées PDF/A-3 Factur-X)', async () => {
    const admin = await login(ADMIN);
    const inv = await issuedInvoice(admin);
    const bytes = new Uint8Array(await (await call(`${BASE}/${inv.id}/pdf`, { cookie: admin })).arrayBuffer());
    const doc = await PDFDocument.load(bytes);

    const af = doc.catalog.lookup(PDFName.of('AF'), PDFArray);
    const spec = af.lookup(0, PDFDict);
    expect(spec.get(PDFName.of('AFRelationship'))).toEqual(PDFName.of('Alternative'));
    expect(String(spec.get(PDFName.of('F')))).toBe('(factur-x.xml)');
    const names = doc.catalog.lookup(PDFName.of('Names'), PDFDict).lookup(PDFName.of('EmbeddedFiles'), PDFDict).lookup(PDFName.of('Names'), PDFArray);
    expect(String(names.get(0))).toBe('(factur-x.xml)');

    const latin1 = new TextDecoder('latin1').decode(bytes);
    expect(latin1).toContain('<pdfaid:part>3</pdfaid:part>');
    expect(latin1).toContain('<fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>');
    expect(latin1).toContain('<fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>');
  });

  it('avoir : type 381, montants positifs, référence à la facture d’origine', async () => {
    const admin = await login(ADMIN);
    const inv = await issuedInvoice(admin);
    const { id } = await json<{ id: string }>(await call(`${BASE}/${inv.id}/credit-note`, { method: 'POST', cookie: admin }));
    const draft = await json<InvoiceDetail>(await call(`${BASE}/${id}`, { cookie: admin }));
    await call(`${BASE}/${id}/issue`, { method: 'POST', cookie: admin, body: { baseUpdatedAt: draft.updatedAt } });
    const xml = await (await call(`${BASE}/${id}/factur-x.xml`, { cookie: admin })).text();
    assertWellFormed(xml);
    expect(xml).toContain('<ram:TypeCode>381</ram:TypeCode>');
    expect(xml).toContain('<ram:BilledQuantity unitCode="DAY">3</ram:BilledQuantity>');
    expect(tagValue(xml, 'GrandTotalAmount')).toEqual(['1800.00']);
    expect(xml).toContain('<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>FA-2026-0001</ram:IssuerAssignedID></ram:InvoiceReferencedDocument>');
  });

  it('XML réservé à l’administration', async () => {
    const admin = await login(ADMIN);
    const inv = await issuedInvoice(admin);
    const consultant = await login(CONSULTANT);
    expect((await call(`${BASE}/${inv.id}/factur-x.xml`, { cookie: consultant })).status).toBe(403);
  });

  it('TVA sur les débits, unités, notes libres', () => {
    const d: FacturXData = {
      kind: 'FACTURE', number: 'FA-2026-0009', issueDate: '2026-12-01', dueDate: '2026-12-31', month: '2026-11',
      seller: { name: 'Orkidea', legalForm: 'SAS', capital: '1 000 €', address: '', siret: '98765432100019', rcs: 'Paris', vatNumber: 'FR12987654321', iban: '', bic: '', postal: { line: 'a', postcode: '75001', city: 'Paris', country: 'FR' } },
      buyer: { name: 'Client <Test>', address: '', siren: '', vatNumber: '', postal: { line: 'b', postcode: '69001', city: 'Lyon', country: 'FR' } },
      mission: 'M', consultant: 'C', purchaseOrder: null, creditedNumber: null,
      lines: [{ description: 'Astreinte', quantity: 1.5, unit: 'heure', unitPrice: 6000 }, { description: 'Forfait', quantity: 1, unit: 'forfait', unitPrice: 10000 }],
      vatRate: 20, totals: { ht: 19000, vat: 3800, ttc: 22800 }, vatOnDebits: true, latePenalty: 'trois fois le taux d’intérêt légal', notes: 'Merci',
    };
    const xml = buildFacturXml(d);
    assertWellFormed(xml);
    expect(xml).toContain('<ram:Name>Client &lt;Test&gt;</ram:Name>');
    expect(xml).toContain('<ram:BilledQuantity unitCode="HUR">1.5</ram:BilledQuantity>');
    expect(xml).toContain('<ram:BilledQuantity unitCode="C62">1</ram:BilledQuantity>');
    expect(tagValue(xml, 'DueDateTypeCode')).toEqual(['5']); // TVA exigible à la facturation (débits)
    expect(tagValue(xml, 'SubjectCode')).toEqual(['PMT', 'PMD', 'AAB', 'AAI']);
    expect(xml).not.toContain('SpecifiedTradeSettlementPaymentMeans'); // pas d'IBAN, pas de moyen de paiement
    expect(xml).not.toContain('SpecifiedLegalOrganization><ram:ID schemeID="0002"></ram:ID>');
  });
});
