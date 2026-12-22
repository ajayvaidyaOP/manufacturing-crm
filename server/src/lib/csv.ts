import type { Response } from 'express';
import type { Row } from '../db/index.js';

function cell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  let s = String(value);
  // Neutralise spreadsheet formula injection from user-entered text.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: Row[], columns: [key: string, header: string][]): string {
  const lines = [columns.map(([, h]) => cell(h)).join(',')];
  for (const row of rows) lines.push(columns.map(([k]) => cell(row[k])).join(','));
  // BOM so Excel opens UTF-8 (₹, names) correctly.
  return `\ufeff${lines.join('\r\n')}\r\n`;
}

export function sendCsv(res: Response, filename: string, rows: Row[], columns: [string, string][]) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(toCsv(rows, columns));
}
