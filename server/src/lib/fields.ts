// Zod field builders for HTML-form payloads.
// "nullable" variants turn '' into NULL (clears the value);
// "optional" variants turn '' into "not provided" (for NOT NULL columns with defaults).
import { z } from 'zod';

const toNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const toSkip = (v: unknown) => (v === null || (typeof v === 'string' && v.trim() === '') ? undefined : v);
const toNumber = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v);

export const text = (max = 500) => z.preprocess(toNull, z.string().trim().max(max).nullable().optional());
export const optText = (max = 200) => z.preprocess(toSkip, z.string().trim().max(max).optional());
export const reqText = (max = 200) => z.string({ error: 'Required' }).trim().min(1, 'Required').max(max);

export const date = z.preprocess(toNull, z.iso.date('Use YYYY-MM-DD').nullable().optional());
export const optDate = z.preprocess(toSkip, z.iso.date('Use YYYY-MM-DD').optional());
export const reqDate = z.iso.date('Pick a date');

export const num = (min = 0, max = 1e12) =>
  z.preprocess((v) => toNumber(toNull(v)), z.number('Enter a number').min(min).max(max).nullable().optional());
export const optNum = (min = 0, max = 1e12) =>
  z.preprocess((v) => toNumber(toSkip(v)), z.number('Enter a number').min(min).max(max).optional());
export const reqNum = (min = 0, max = 1e12) => z.preprocess(toNumber, z.number('Enter a number').min(min).max(max));

const idSchema = z.number().int().positive();
export const id = z.preprocess((v) => toNumber(toNull(v)), idSchema.nullable().optional());
export const reqId = z.preprocess((v) => toNumber(toNull(v)), z.number({ error: 'Required' }).int().positive());

export const bool = z.preprocess(
  (v) => (v === undefined ? undefined : v === true || v === 1 || v === 'true' || v === '1'),
  z.boolean().optional(),
);

export const oneOf = <const T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(toNull, z.enum(values).nullable().optional());
export const optOneOf = <const T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(toSkip, z.enum(values).optional());
export const reqOneOf = <const T extends readonly [string, ...string[]]>(values: T) => z.enum(values);

export const email = z.preprocess(toNull, z.email('Enter a valid email').max(200).nullable().optional());
export const phone = z.preprocess(
  toNull,
  z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number').nullable().optional(),
);
export const gstin = z.preprocess(
  (v) => (typeof v === 'string' ? toNull(v.trim().toUpperCase()) : v),
  z.string().regex(/^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]{3}$/, 'GSTIN must be 15 characters').nullable().optional(),
);
