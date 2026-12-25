import type { PayLine, PayTotals } from '@peopletrak/payroll-engine';
import PDFDocument from 'pdfkit';
import { shortDate } from '../../common/dates';
import { fmtAmount, fmtBalboas } from './labels';

/** Everything printed on one payslip (FR-COM-01). */
export interface PayslipDoc {
  company: {
    legalName: string;
    ruc: string;
    dv: string;
    cssEmployerNumber: string;
    address: string | null;
    phone: string | null;
    contactEmail: string | null;
  };
  /** PNG or JPEG: what PDF can embed. A WebP logo is left out. */
  logo: Uint8Array | null;
  run: {
    id: string;
    name: string;
    start: string;
    end: string;
    payDate: string;
    approvedAt: Date;
  };
  employee: {
    name: string;
    /** «•••1001»: the payslip never carries the full document. */
    idDocument: string;
    position: string;
    department: string | null;
    socialSecurityNumber: string | null;
    /** «Banco General · ahorros •••4567», or null without an account. */
    account: string | null;
  };
  lines: PayLine[];
  totals: PayTotals;
  /** Pending vacation days on a date (FR-VAC-07); payslips before it have none. */
  vacationBalance?: { days: number; date: string };
}

const INK = '#11333F';
const MUTED = '#56656B';
const LINE = '#DDE7E7';
const SUNKEN = '#EBF0F0';
const BRAND = '#2E9C86';
const PRIMARY_SOFT = '#E6F4F1';

const PAGE = { width: 612, height: 792, margin: 48 };
const RIGHT = PAGE.width - PAGE.margin;
const WIDTH = PAGE.width - 2 * PAGE.margin;

/**
 * Renders payslips, one per page, as a single PDF. Fixed metadata dates make
 * the bytes depend only on the data: downloading again gives the same file
 * (RN-SAL-03).
 */
export function renderPayslips(docs: PayslipDoc[]): Promise<Buffer> {
  const pdf = new PDFDocument({
    size: 'LETTER',
    margin: PAGE.margin,
    autoFirstPage: false,
    info: {
      Title:
        docs.length === 1
          ? `Comprobante de pago · ${docs[0].employee.name} · ${docs[0].run.name}`
          : `Comprobantes de pago · ${docs[0]?.run.name ?? ''}`,
      Author: docs[0]?.company.legalName ?? '',
      Creator: 'Peopletrak',
      Producer: 'Peopletrak',
      CreationDate: docs[0]?.run.approvedAt ?? new Date(0),
      ModDate: docs[0]?.run.approvedAt ?? new Date(0),
    },
  });
  const chunks: Buffer[] = [];
  pdf.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
  });
  for (const doc of docs) page(pdf, doc);
  pdf.end();
  return done;
}

function page(pdf: PDFKit.PDFDocument, d: PayslipDoc) {
  pdf.addPage();
  let y = PAGE.margin;

  // Header: the company's logo (or name) left, the document right.
  if (!drawLogo(pdf, d.logo, y)) {
    pdf
      .font('Helvetica-Bold')
      .fontSize(14)
      .fillColor(INK)
      .text(d.company.legalName, PAGE.margin, y + 14, { width: 280 });
  }
  pdf
    .font('Helvetica-Bold')
    .fontSize(16)
    .fillColor(INK)
    .text('Comprobante de pago', PAGE.margin, y, {
      width: WIDTH,
      align: 'right',
    });
  pdf
    .font('Helvetica')
    .fontSize(10)
    .fillColor(MUTED)
    .text(d.run.name, PAGE.margin, y + 21, { width: WIDTH, align: 'right' })
    .text(
      `Del ${shortDate(d.run.start)} al ${shortDate(d.run.end)} · pago ${shortDate(d.run.payDate)}`,
      PAGE.margin,
      y + 34,
      { width: WIDTH, align: 'right' },
    );
  y += 62;
  rule(pdf, y);
  y += 12;

  // Company and employee, side by side.
  const half = (WIDTH - 24) / 2;
  const left = block(pdf, PAGE.margin, y, half, 'Empresa', [
    [d.company.legalName, true],
    [`RUC ${d.company.ruc} DV ${d.company.dv}`],
    [`Número patronal CSS ${d.company.cssEmployerNumber}`],
    ...(d.company.address ? [[d.company.address] as [string]] : []),
    ...([d.company.phone, d.company.contactEmail].filter(Boolean).length
      ? [
          [
            [d.company.phone, d.company.contactEmail]
              .filter(Boolean)
              .join(' · '),
          ] as [string],
        ]
      : []),
  ]);
  const right = block(pdf, PAGE.margin + half + 24, y, half, 'Colaborador', [
    [d.employee.name, true],
    [
      `Cédula ${d.employee.idDocument}${d.employee.socialSecurityNumber ? ` · Seguro social ${d.employee.socialSecurityNumber}` : ''}`,
    ],
    [[d.employee.position, d.employee.department].filter(Boolean).join(' · ')],
    [
      d.employee.account
        ? `Cuenta ${d.employee.account}`
        : 'Sin cuenta bancaria: pago por cheque o efectivo',
    ],
  ]);
  y = Math.max(left, right) + 18;

  // Earnings, deductions and the net.
  const earnings = d.lines.filter((l) => l.kind === 'earning');
  const deductions = d.lines.filter((l) => l.kind === 'deduction');
  const employer = d.lines.filter((l) => l.kind === 'employer');
  y = section(pdf, y, 'Ingresos', earnings, 'Total ingresos', d.totals.gross);
  y = section(
    pdf,
    y + 10,
    'Deducciones',
    deductions,
    'Total deducciones',
    d.totals.deductions,
  );

  y += 12;
  pdf.rect(PAGE.margin, y, WIDTH, 40).fill(PRIMARY_SOFT);
  pdf
    .font('Helvetica-Bold')
    .fontSize(12)
    .fillColor(INK)
    .text('Neto a pagar', PAGE.margin + 12, y + 14);
  pdf
    .font('Helvetica-Bold')
    .fontSize(16)
    .fillColor(INK)
    .text(fmtBalboas(d.totals.net), PAGE.margin, y + 11, {
      width: WIDTH - 12,
      align: 'right',
    });
  y += 58;

  if (d.vacationBalance) {
    pdf
      .font('Helvetica')
      .fontSize(9)
      .fillColor(MUTED)
      .text(
        `Vacaciones pendientes al ${shortDate(d.vacationBalance.date)}: ${d.vacationBalance.days.toFixed(1)} días`,
        PAGE.margin + 8,
        y - 8,
        { width: WIDTH - 16 },
      );
    y += 14;
  }

  // What the employer pays on top: informative, not deducted.
  if (employer.length) {
    section(
      pdf,
      y,
      'Aportes del empleador (no se descuentan)',
      employer,
      'Total aportes',
      d.totals.employerContributions,
      true,
    );
  }

  footer(pdf, d);
}

/** Draws the logo; false when there is none or it can't be decoded. */
function drawLogo(
  pdf: PDFKit.PDFDocument,
  bytes: Uint8Array | null,
  y: number,
): boolean {
  const logo = embeddable(bytes);
  if (!logo) return false;
  try {
    // pdfkit decodes the image before drawing, so a broken file throws
    // without leaving anything on the page.
    pdf.image(Buffer.from(logo), PAGE.margin, y, {
      fit: [150, 48],
      valign: 'center',
    });
    return true;
  } catch {
    return false;
  }
}

/** PDF embeds PNG and JPEG; anything else is left out. */
function embeddable(bytes: Uint8Array | null): Uint8Array | null {
  if (!bytes || bytes.length < 4) return null;
  const png =
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47;
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return png || jpeg ? bytes : null;
}

function rule(pdf: PDFKit.PDFDocument, y: number, color = LINE) {
  pdf
    .moveTo(PAGE.margin, y)
    .lineTo(RIGHT, y)
    .lineWidth(0.75)
    .strokeColor(color)
    .stroke();
}

/** A titled block of lines; returns where it ends. */
function block(
  pdf: PDFKit.PDFDocument,
  x: number,
  y: number,
  width: number,
  title: string,
  rows: ([string] | [string, boolean])[],
): number {
  pdf
    .font('Helvetica-Bold')
    .fontSize(8)
    .fillColor(MUTED)
    .text(title, x, y, { width });
  let at = y + 13;
  for (const [text, strong] of rows) {
    if (!text) continue;
    pdf
      .font(strong ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(strong ? 11 : 9)
      .fillColor(strong ? INK : MUTED);
    pdf.text(text, x, at, { width });
    at = pdf.y + 2;
  }
  return at;
}

/** A table of lines with its total; returns where it ends. */
function section(
  pdf: PDFKit.PDFDocument,
  y: number,
  title: string,
  lines: PayLine[],
  totalLabel: string,
  total: string,
  muted = false,
): number {
  const amountWidth = 90;
  const textWidth = WIDTH - amountWidth - 24;
  pdf.rect(PAGE.margin, y, WIDTH, 20).fill(SUNKEN);
  pdf
    .font('Helvetica-Bold')
    .fontSize(9)
    .fillColor(INK)
    .text(title, PAGE.margin + 8, y + 6, { width: textWidth })
    .text('B/.', PAGE.margin, y + 6, { width: WIDTH - 8, align: 'right' });
  y += 26;
  for (const l of lines) {
    pdf
      .font('Helvetica')
      .fontSize(10)
      .fillColor(muted ? MUTED : INK)
      .text(l.label, PAGE.margin + 8, y, { width: textWidth });
    const labelEnd = pdf.y;
    pdf.text(fmtAmount(l.amount), PAGE.margin, y, {
      width: WIDTH - 8,
      align: 'right',
    });
    let end = labelEnd;
    if (l.formula && l.formula !== l.label) {
      pdf
        .font('Helvetica')
        .fontSize(8)
        .fillColor(MUTED)
        .text(l.formula, PAGE.margin + 8, labelEnd + 1, { width: textWidth });
      end = pdf.y;
    }
    y = end + 6;
  }
  rule(pdf, y);
  y += 6;
  pdf
    .font('Helvetica-Bold')
    .fontSize(10)
    .fillColor(muted ? MUTED : INK)
    .text(totalLabel, PAGE.margin + 8, y, { width: textWidth })
    .text(fmtAmount(total), PAGE.margin, y, {
      width: WIDTH - 8,
      align: 'right',
    });
  return pdf.y + 4;
}

function footer(pdf: PDFKit.PDFDocument, d: PayslipDoc) {
  const y = PAGE.height - PAGE.margin - 22;
  rule(pdf, y - 8);
  mark(pdf, PAGE.margin, y, 14);
  pdf
    .font('Helvetica-Bold')
    .fontSize(9)
    .fillColor(INK)
    .text('Peopletrak', PAGE.margin + 18, y + 2, { lineBreak: false });
  pdf
    .font('Helvetica')
    .fontSize(8)
    .fillColor(MUTED)
    .text(
      `Planilla aprobada el ${shortDate(d.run.approvedAt.toISOString().slice(0, 10))} · ref. ${d.run.id.slice(0, 8)}`,
      PAGE.margin,
      y + 3,
      { width: WIDTH, align: 'right', lineBreak: false },
    );
}

/** The Peopletrak mark, drawn: one deep bar and three brand bars. */
function mark(pdf: PDFKit.PDFDocument, x: number, y: number, size: number) {
  const u = size / 64;
  pdf.roundedRect(x + 12 * u, y + 10 * u, 8 * u, 44 * u, 3 * u).fill(INK);
  for (const [top, w] of [
    [10, 22],
    [22, 28],
    [34, 18],
  ] as const)
    pdf.roundedRect(x + 24 * u, y + top * u, w * u, 8 * u, 3 * u).fill(BRAND);
}
