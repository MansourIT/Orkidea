import { PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import { lineTotal, type InvoiceLine } from '../../../../shared/factures';
import type { InvoicePdfData } from './invoice.pdf';

/**
 * Factur-X 1.0, profil EN 16931 : facture lisible (PDF) et structurée (XML UN/CEFACT CII) dans un même fichier.
 * Le XML est joint au PDF sous le nom « factur-x.xml » (relation « Alternative ») et décrit par les métadonnées XMP.
 * C'est le format hybride accepté par les plateformes agréées de la réforme de la facturation électronique.
 */

export const FACTURX_FILENAME = 'factur-x.xml';

/** Adresse postale structurée (obligatoire dans le XML : code postal, ville, pays). */
export interface PostalAddress {
  line: string;
  postcode: string;
  city: string;
  /** Code pays ISO 3166-1 alpha-2. */
  country: string;
}

/** Données de facture avec les adresses structurées (factures émises depuis la prise en charge de Factur-X). */
export type FacturXData = InvoicePdfData & {
  seller: InvoicePdfData['seller'] & { postal: PostalAddress };
  buyer: InvoicePdfData['buyer'] & { postal: PostalAddress };
};

export function isFacturXReady(d: InvoicePdfData): d is FacturXData {
  return !!(d.seller as Partial<FacturXData['seller']>).postal && !!(d.buyer as Partial<FacturXData['buyer']>).postal;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const date102 = (iso: string) => `<udt:DateTimeString format="102">${iso.replace(/-/g, '')}</udt:DateTimeString>`;
/** Montant en centimes → « 13000.00 ». */
const amount = (cents: number) => (cents / 100).toFixed(2);
const quantity = (q: number) => String(Math.round(q * 10_000) / 10_000);
/** Unités UN/ECE Rec. 20 : jour, heure, unité (forfait). */
const UNIT_CODE: Record<InvoiceLine['unit'], string> = { jour: 'DAY', heure: 'HUR', forfait: 'C62' };

const tag = (name: string, value: string | null | undefined, attrs = '') => (value === null || value === undefined || value === '' ? '' : `<ram:${name}${attrs}>${esc(value)}</ram:${name}>`);

function party(role: 'SellerTradeParty' | 'BuyerTradeParty', p: { name: string; siren: string; vatNumber: string; postal: PostalAddress }): string {
  return `<ram:${role}>
      ${tag('Name', p.name)}
      ${p.siren ? `<ram:SpecifiedLegalOrganization>${tag('ID', p.siren, ' schemeID="0002"')}</ram:SpecifiedLegalOrganization>` : ''}
      <ram:PostalTradeAddress>
        ${tag('PostcodeCode', p.postal.postcode)}
        ${tag('LineOne', p.postal.line)}
        ${tag('CityName', p.postal.city)}
        ${tag('CountryID', p.postal.country)}
      </ram:PostalTradeAddress>
      ${p.vatNumber ? `<ram:SpecifiedTaxRegistration>${tag('ID', p.vatNumber, ' schemeID="VA"')}</ram:SpecifiedTaxRegistration>` : ''}
    </ram:${role}>`;
}

/** Dernier jour du mois facturé (« 2026-11 » → « 2026-11-30 »). */
function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/**
 * XML CII au profil EN 16931. Un avoir (381) porte des montants positifs : c'est son type qui en fait une annulation,
 * et il référence la facture d'origine.
 */
export function buildFacturXml(d: FacturXData): string {
  const credit = d.kind === 'AVOIR';
  const sign = credit ? -1 : 1;
  const lines = d.lines.map((l, i) => {
    const total = sign * lineTotal(l);
    return `<ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>${i + 1}</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct>${tag('Name', l.description)}</ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${amount(l.unitPrice)}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="${UNIT_CODE[l.unit]}">${quantity(sign * l.quantity)}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>${d.vatRate}</ram:RateApplicablePercent></ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${amount(total)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>`;
  });
  const ht = sign * d.totals.ht;
  const vat = sign * d.totals.vat;
  const ttc = sign * d.totals.ttc;
  const notes = [
    ['PMT', `Pénalités de retard : ${d.latePenalty}.`],
    ['PMD', 'Indemnité forfaitaire pour frais de recouvrement en cas de retard de paiement : 40 euros.'],
    ['AAB', 'Pas d’escompte pour paiement anticipé.'],
    ...(d.notes ? [['AAI', d.notes]] : []),
  ];

  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    ${tag('ID', d.number)}
    <ram:TypeCode>${credit ? '381' : '380'}</ram:TypeCode>
    <ram:IssueDateTime>${date102(d.issueDate)}</ram:IssueDateTime>
    ${notes.map(([code, text]) => `<ram:IncludedNote>${tag('Content', text)}<ram:SubjectCode>${code}</ram:SubjectCode></ram:IncludedNote>`).join('\n    ')}
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    ${lines.join('\n    ')}
    <ram:ApplicableHeaderTradeAgreement>
      ${party('SellerTradeParty', { name: d.seller.name, siren: d.seller.siret.slice(0, 9), vatNumber: d.seller.vatNumber, postal: d.seller.postal })}
      ${party('BuyerTradeParty', { name: d.buyer.name, siren: d.buyer.siren, vatNumber: d.buyer.vatNumber, postal: d.buyer.postal })}
      ${d.purchaseOrder ? `<ram:BuyerOrderReferencedDocument>${tag('IssuerAssignedID', d.purchaseOrder)}</ram:BuyerOrderReferencedDocument>` : ''}
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery/>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      ${
        d.seller.iban
          ? `<ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount>${tag('IBANID', d.seller.iban.replace(/\s/g, ''))}</ram:PayeePartyCreditorFinancialAccount>
        ${d.seller.bic ? `<ram:PayeeSpecifiedCreditorFinancialInstitution>${tag('BICID', d.seller.bic.replace(/\s/g, ''))}</ram:PayeeSpecifiedCreditorFinancialInstitution>` : ''}
      </ram:SpecifiedTradeSettlementPaymentMeans>`
          : ''
      }
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>${amount(vat)}</ram:CalculatedAmount>
        <ram:TypeCode>VAT</ram:TypeCode>
        <ram:BasisAmount>${amount(ht)}</ram:BasisAmount>
        <ram:CategoryCode>S</ram:CategoryCode>
        <ram:DueDateTypeCode>${d.vatOnDebits ? '5' : '72'}</ram:DueDateTypeCode>
        <ram:RateApplicablePercent>${d.vatRate}</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>
      <ram:BillingSpecifiedPeriod>
        <ram:StartDateTime>${date102(`${d.month}-01`)}</ram:StartDateTime>
        <ram:EndDateTime>${date102(monthEnd(d.month))}</ram:EndDateTime>
      </ram:BillingSpecifiedPeriod>
      <ram:SpecifiedTradePaymentTerms><ram:DueDateDateTime>${date102(d.dueDate)}</ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>${amount(ht)}</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>${amount(ht)}</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">${amount(vat)}</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>${amount(ttc)}</ram:GrandTotalAmount>
        <ram:DuePayableAmount>${amount(ttc)}</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
      ${d.creditedNumber ? `<ram:InvoiceReferencedDocument>${tag('IssuerAssignedID', d.creditedNumber)}</ram:InvoiceReferencedDocument>` : ''}
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`
    .replace(/^\s*\n/gm, '');
}

/** Métadonnées XMP : identification PDF/A-3 et schéma d'extension Factur-X (obligatoires pour que le XML soit reconnu). */
function xmp(d: FacturXData, isoDate: string): string {
  const title = esc(`${d.kind === 'AVOIR' ? 'Avoir' : 'Facture'} ${d.number}`);
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description>
    <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
      <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${title}</rdf:li></rdf:Alt></dc:title>
      <dc:creator><rdf:Seq><rdf:li>${esc(d.seller.name)}</rdf:li></rdf:Seq></dc:creator>
    </rdf:Description>
    <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:CreatorTool>Orkidea CRA</xmp:CreatorTool><xmp:CreateDate>${isoDate}</xmp:CreateDate><xmp:ModifyDate>${isoDate}</xmp:ModifyDate></rdf:Description>
    <rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><pdf:Producer>Orkidea CRA</pdf:Producer></rdf:Description>
    <rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#">
      <fx:DocumentType>INVOICE</fx:DocumentType><fx:DocumentFileName>${FACTURX_FILENAME}</fx:DocumentFileName><fx:Version>1.0</fx:Version><fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>
    </rdf:Description>
    <rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">
      <pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource">
        <pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>
        <pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI>
        <pdfaSchema:prefix>fx</pdfaSchema:prefix>
        <pdfaSchema:property><rdf:Seq>
          <rdf:li rdf:parseType="Resource"><pdfaProperty:name>DocumentFileName</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>The name of the embedded XML document</pdfaProperty:description></rdf:li>
          <rdf:li rdf:parseType="Resource"><pdfaProperty:name>DocumentType</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>The type of the hybrid document in capital letters, e.g. INVOICE or ORDER</pdfaProperty:description></rdf:li>
          <rdf:li rdf:parseType="Resource"><pdfaProperty:name>Version</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>The actual version of the standard applying to the embedded XML document</pdfaProperty:description></rdf:li>
          <rdf:li rdf:parseType="Resource"><pdfaProperty:name>ConformanceLevel</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>The conformance level of the embedded XML document</pdfaProperty:description></rdf:li>
        </rdf:Seq></pdfaSchema:property>
      </rdf:li></rdf:Bag></pdfaExtension:schemas>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

/** Joint le XML au PDF (fichier associé « Alternative ») et pose les métadonnées XMP Factur-X. */
export async function embedFacturX(pdf: Uint8Array, d: FacturXData, xml: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  const ctx = doc.context;
  const date = new Date(`${d.issueDate}T00:00:00Z`);
  const isoDate = date.toISOString().replace('.000Z', 'Z');
  const pdfDate = PDFString.fromDate(date);
  const bytes = new TextEncoder().encode(xml);

  const file = ctx.flateStream(bytes, {
    Type: 'EmbeddedFile',
    Subtype: 'text/xml',
    Params: { Size: bytes.length, ModDate: pdfDate, CreationDate: pdfDate },
  });
  const fileRef = ctx.register(file);
  const spec = ctx.obj({
    Type: 'Filespec',
    F: PDFString.of(FACTURX_FILENAME),
    UF: PDFHexString.fromText(FACTURX_FILENAME),
    Desc: PDFString.of('Factur-X'),
    AFRelationship: 'Alternative',
    EF: { F: fileRef, UF: fileRef },
  });
  const specRef = ctx.register(spec);

  const catalog = doc.catalog;
  catalog.set(PDFName.of('Names'), ctx.obj({ EmbeddedFiles: { Names: [PDFString.of(FACTURX_FILENAME), specRef] } }));
  catalog.set(PDFName.of('AF'), ctx.obj([specRef]));
  const metadata = ctx.stream(xmp(d, isoDate), { Type: 'Metadata', Subtype: 'XML' });
  catalog.set(PDFName.of('Metadata'), ctx.register(metadata));
  return doc.save({ useObjectStreams: false });
}
