import type { Order, Restaurant, RestaurantPrinterConfig } from '../shared/types';
import {
  formatLkr,
  formatLocationTitle,
  type FinalBillBreakdown,
} from '../shared/orderLogic';

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

function asciiBytes(text: string): number[] {
  const clean = text.replace(/[^\x20-\x7e]/g, ' ');
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) out.push(clean.charCodeAt(i));
  return out;
}

function padLine(left: string, right: string, width: number): string {
  const l = left.replace(/[^\x20-\x7e]/g, ' ').trim();
  const r = right.replace(/[^\x20-\x7e]/g, ' ').trim();
  const space = Math.max(1, width - l.length - r.length);
  if (l.length + r.length + 1 > width) {
    return `${l.slice(0, Math.max(1, width - r.length - 1))} ${r}`;
  }
  return `${l}${' '.repeat(space)}${r}`;
}

export interface ThermalBillPayload {
  kind: 'bill';
  restaurant: Pick<Restaurant, 'name' | 'address' | 'contactPhone'>;
  locationTitle: string;
  sessionCode?: string;
  orders: Order[];
  bill: FinalBillBreakdown;
  roomRateUnit?: 'per_night' | 'fixed_stay';
  printedAt?: string;
}

export interface ThermalKotPayload {
  kind: 'kot';
  restaurantName: string;
  order: Order;
  printedAt?: string;
}

export type ThermalPrintPayload = ThermalBillPayload | ThermalKotPayload;

function buildPlainTextLines(payload: ThermalPrintPayload, cols: number): string[] {
  const sep = '-'.repeat(cols);
  const dbl = '='.repeat(cols);
  const nowStr = (payload.printedAt ? new Date(payload.printedAt) : new Date()).toLocaleString();

  if (payload.kind === 'kot') {
    const loc = formatLocationTitle(payload.order.locationType, payload.order.tableNumber);
    const lines: string[] = [
      '*** KITCHEN ORDER TICKET ***',
      payload.restaurantName.toUpperCase(),
      sep,
      padLine(`ORDER: ${payload.order.orderNumber}`, loc, cols),
      `TIME: ${nowStr}`,
      dbl,
    ];
    for (const item of payload.order.items) {
      lines.push(`${item.quantity}x ${item.name}`);
      if (item.selectedOptions?.length) {
        lines.push(`   + ${item.selectedOptions.map((o) => o.choiceLabel).join(', ')}`);
      }
      if (item.notes) {
        lines.push(`   NOTE: ${item.notes}`);
      }
    }
    if (payload.order.customerNotes) {
      lines.push(sep);
      lines.push(`GUEST NOTE: ${payload.order.customerNotes}`);
    }
    lines.push(dbl);
    return lines;
  }

  const lines: string[] = [
    payload.restaurant.name.toUpperCase(),
    ...(payload.restaurant.address ? [payload.restaurant.address] : []),
    ...(payload.restaurant.contactPhone ? [`Tel: ${payload.restaurant.contactPhone}`] : []),
    sep,
    padLine(payload.locationTitle, payload.sessionCode ? `PIN ${payload.sessionCode}` : '', cols),
    `Date: ${nowStr}`,
    dbl,
  ];

  for (const ord of payload.orders) {
    if (ord.status === 'cancelled') continue;
    for (const item of ord.items) {
      lines.push(padLine(`${item.quantity}x ${item.name}`, formatLkr(item.lineTotal), cols));
      if (item.selectedOptions?.length) {
        lines.push(`   (${item.selectedOptions.map((o) => o.choiceLabel).join(', ')})`);
      }
    }
  }

  if (payload.bill.roomCharge > 0) {
    const stayLabel =
      payload.roomRateUnit === 'fixed_stay'
        ? 'Room Charge (Fixed)'
        : `Room Stay (${payload.bill.nights} night${payload.bill.nights > 1 ? 's' : ''})`;
    lines.push(sep);
    lines.push(padLine(stayLabel, formatLkr(payload.bill.roomCharge), cols));
  }

  lines.push(sep);
  lines.push(padLine('Subtotal', formatLkr(payload.bill.subtotal), cols));
  if (payload.bill.serviceCharge > 0) {
    lines.push(
      padLine(
        `Service Charge (${payload.bill.serviceChargePercent}%)`,
        formatLkr(payload.bill.serviceCharge),
        cols,
      ),
    );
  }
  if (payload.bill.vat > 0) {
    lines.push(
      padLine(`VAT (${payload.bill.vatPercent}%)`, formatLkr(payload.bill.vat), cols),
    );
  }
  lines.push(dbl);
  lines.push(padLine('GRAND TOTAL', formatLkr(payload.bill.grandTotal), cols));
  lines.push(dbl);
  lines.push('Thank you for dining with us!');
  return lines;
}

export function buildEscPosBytes(
  payload: ThermalPrintPayload,
  paperWidth: '80mm' | '58mm' = '80mm',
): Uint8Array {
  const cols = paperWidth === '58mm' ? 32 : 48;
  const lines = buildPlainTextLines(payload, cols);
  const buf: number[] = [
    ESC, 0x40, // Initialize printer
    ESC, 0x61, 0x01, // Center align
    ESC, 0x45, 0x01, // Bold ON
    GS, 0x21, 0x11, // Double width + height
    ...asciiBytes(lines[0] ?? ''),
    LF,
    GS, 0x21, 0x00, // Normal size
    ESC, 0x45, 0x00, // Bold OFF
    ESC, 0x61, 0x00, // Left align
  ];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const isTotal = line.startsWith('GRAND TOTAL') || line.startsWith('ORDER:');
    if (isTotal) buf.push(ESC, 0x45, 0x01);
    buf.push(...asciiBytes(line), LF);
    if (isTotal) buf.push(ESC, 0x45, 0x00);
  }

  // Feed 4 lines & partial cut
  buf.push(LF, LF, LF, LF, GS, 0x56, 0x42, 0x00);
  return new Uint8Array(buf);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function printViaBrowserThermal(
  payload: ThermalPrintPayload,
  paperWidth: '80mm' | '58mm',
): void {
  const cols = paperWidth === '58mm' ? 32 : 48;
  const lines = buildPlainTextLines(payload, cols);
  const escaped = lines
    .map((l) => l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'))
    .join('\n');

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(`<!doctype html><html><head><style>
    @page { size: ${paperWidth} auto; margin: 0; }
    body { margin: 0; padding: 3mm; font-family: 'Courier New', Courier, monospace; font-size: ${
      paperWidth === '58mm' ? '10px' : '12px'
    }; line-height: 1.35; color: #000; background: #fff; }
    pre { margin: 0; white-space: pre-wrap; word-break: break-word; }
  </style></head><body><pre>${escaped}</pre></body></html>`);
  doc.close();
  iframe.contentWindow?.focus();
  iframe.contentWindow?.print();
  window.setTimeout(() => iframe.remove(), 1500);
}

/**
 * Prints a KOT or Final Bill using the restaurant's configured thermal printer integration.
 */
export async function printThermalDocument(
  config: RestaurantPrinterConfig | undefined,
  payload: ThermalPrintPayload,
): Promise<{ ok: boolean; message: string }> {
  const paperWidth = config?.paperWidth ?? '80mm';
  const mode = config?.mode ?? 'browser';

  if (mode === 'rawbt') {
    const bytes = buildEscPosBytes(payload, paperWidth);
    const b64 = bytesToBase64(bytes);
    window.location.href = `rawbt:base64,${b64}`;
    return { ok: true, message: 'Sent ESC/POS ticket to RawBT Bluetooth printer.' };
  }

  if (mode === 'bridge' && config?.bridgeUrl?.trim()) {
    const bytes = buildEscPosBytes(payload, paperWidth);
    const cols = paperWidth === '58mm' ? 32 : 48;
    const res = await fetch(config.bridgeUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: payload.kind,
        paperWidth,
        escposBase64: bytesToBase64(bytes),
        text: buildPlainTextLines(payload, cols).join('\n'),
      }),
    });
    if (!res.ok) {
      throw new Error(`Print bridge returned HTTP ${res.status}.`);
    }
    return { ok: true, message: 'Sent to local thermal print bridge.' };
  }

  if (mode === 'escpos_usb') {
    const navSerial = (
      navigator as Navigator & {
        serial?: {
          requestPort: () => Promise<{
            open: (opts: { baudRate: number }) => Promise<void>;
            writable: WritableStream<Uint8Array> | null;
            close: () => Promise<void>;
          }>;
        };
      }
    ).serial;
    if (!navSerial) {
      printViaBrowserThermal(payload, paperWidth);
      return {
        ok: true,
        message: 'Web Serial unsupported in this browser — fell back to 80mm browser print.',
      };
    }
    const port = await navSerial.requestPort();
    await port.open({ baudRate: 9600 });
    const writer = port.writable?.getWriter();
    if (writer) {
      await writer.write(buildEscPosBytes(payload, paperWidth));
      writer.releaseLock();
    }
    await port.close();
    return { ok: true, message: 'Printed directly via USB ESC/POS.' };
  }

  printViaBrowserThermal(payload, paperWidth);
  return { ok: true, message: `Opened ${paperWidth} thermal print view.` };
}
