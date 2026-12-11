// Reads prescriptions (handwritten or printed, photo or PDF) with a vision AI model
// and returns structured medicine data. Enabled when ANTHROPIC_API_KEY is set;
// otherwise the app falls back to local Tesseract OCR (printed text only).
import fs from 'node:fs/promises';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import * as z from 'zod/v4';

const MODEL = process.env.VISION_MODEL || 'claude-opus-5-5';
const EFFORT = process.env.VISION_EFFORT || 'high';

export const visionEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

let client = null;
const getClient = () => (client ??= new Anthropic({ timeout: 120_000, maxRetries: 1 }));

const MedicineSchema = z.object({
  raw_text: z.string().describe('The line exactly as it appears on the prescription, including abbreviations'),
  name: z.string().describe('Medicine name as the doctor intended (brand or generic), e.g. "Dolo 650" or "Pantoprazole"'),
  strength: z.string().nullable().describe('Strength with unit, e.g. "650 mg", "5 ml", or null if not written'),
  form: z
    .enum(['tablet', 'capsule', 'syrup', 'suspension', 'injection', 'drops', 'ointment', 'cream', 'gel', 'inhaler', 'powder', 'other'])
    .nullable(),
  dosage: z.string().nullable().describe('Dose pattern as written, e.g. "1-0-1", "5 ml TDS", "1 tab SOS"'),
  times_per_day: z.number().nullable().describe('Doses per day as a number; null for SOS/as needed or when unclear'),
  duration_days: z.number().nullable().describe('Treatment length in days (convert weeks/months); null if not written'),
  instructions: z.string().nullable().describe('e.g. "after food", "before breakfast", "at bedtime"'),
  confidence: z.enum(['high', 'medium', 'low']).describe('How sure you are of the medicine name'),
});

const PrescriptionSchema = z.object({
  is_prescription: z.boolean().describe('False if the image is not a medical prescription'),
  doctor_name: z.string().nullable(),
  patient_name: z.string().nullable(),
  date: z.string().nullable().describe('Date as written on the prescription'),
  medicines: z.array(MedicineSchema),
  notes: z.string().nullable().describe('Anything the pharmacist should double-check, e.g. illegible items'),
});

const SYSTEM = `You read medical prescriptions written by doctors in India. They are often handwritten, photographed at an angle, or partly illegible.

Extract every medicine the doctor prescribed, in order.

- Read each name the way a trained Indian pharmacist would: use the strength, form and dose to work out the medicine that is commonly sold in India (for example "Dolo 65o" is "Dolo 650", "Pan D" is "Pan-D"). Keep brand names as brands and generic names as generics.
- Never invent a medicine that is not on the page. If a name cannot be read, give your best reading and mark confidence "low".
- Indian dose notation: "1-0-1" is morning-afternoon-night counts; OD = once daily, BD = twice, TDS = three times, QID = four times, HS = at bedtime, SOS = only when needed.
- Convert durations to days ("1 week" = 7, "1 month" = 30).
- Skip lab tests, investigations, diagnoses and general advice (diet, rest, water). Only list medicines.
- If the image is not a prescription, set is_prescription to false and return an empty medicines list.`;

function contentBlockFor(buffer, mimeType) {
  const data = buffer.toString('base64');
  if (mimeType === 'application/pdf') {
    return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } };
  }
  return { type: 'image', source: { type: 'base64', media_type: mimeType, data } };
}

/** One structured-output call on an image or PDF. Throws on API errors so callers can fall back to OCR. */
async function readFileWithAI(buffer, mimeType, system, schema, instruction) {
  const response = await getClient().beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    // If the model declines, the API retries the request on a fallback model automatically
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system,
    output_config: { effort: EFFORT, format: betaZodOutputFormat(schema) },
    messages: [{ role: 'user', content: [contentBlockFor(buffer, mimeType), { type: 'text', text: instruction }] }],
  });

  if (response.stop_reason === 'refusal') throw new Error('The AI model declined to read this file');
  if (response.stop_reason === 'max_tokens') throw new Error('The AI response was cut off');
  if (!response.parsed_output) throw new Error('The AI response could not be parsed');
  return response.parsed_output;
}

/** Reads a prescription file (photo or PDF) into structured medicine data. */
export async function readPrescriptionWithAI(filePath, mimeType) {
  const buffer = await fs.readFile(filePath);
  return readFileWithAI(buffer, mimeType, SYSTEM, PrescriptionSchema, 'Read this prescription and list the medicines.');
}

const InvoiceItemSchema = z.object({
  raw_text: z.string().describe('The product line as printed'),
  name: z.string().describe('Product name as printed, e.g. "DOLO 650 TAB"'),
  strength: z.string().nullable().describe('Strength with unit if printed, e.g. "650 mg"'),
  form: z
    .enum(['tablet', 'capsule', 'syrup', 'suspension', 'injection', 'drops', 'ointment', 'cream', 'gel', 'inhaler', 'powder', 'other'])
    .nullable(),
  quantity: z.number().nullable().describe('Billed quantity in packs/strips/bottles (the Qty column)'),
  free_quantity: z.number().nullable().describe('Free/scheme quantity, if a separate column shows it'),
  mrp: z.number().nullable().describe('MRP per pack in rupees'),
  confidence: z.enum(['high', 'medium', 'low']).describe('How sure you are of the product name'),
});

const InvoiceSchema = z.object({
  is_invoice: z.boolean().describe('False if the image is not a purchase bill, invoice or stock list'),
  supplier: z.string().nullable(),
  items: z.array(InvoiceItemSchema),
});

const INVOICE_SYSTEM = `You read purchase bills that Indian pharmacies receive from medicine distributors (wholesalers), and printed stock lists.

List every product line on the bill, in order.

- Expand short product names the way an Indian pharmacist would ("DOLO-650 TAB" is Dolo 650 tablet, "PAN 40" is Pan 40 tablet).
- Quantity is the number of packs billed (strips, bottles, tubes), not the number of tablets. Put free or scheme quantity in free_quantity.
- Skip totals, taxes, discounts, the distributor's address and any non-product lines.
- Never invent products. If a name is hard to read, give your best reading and mark confidence "low".
- If the image is not a bill or stock list, set is_invoice to false and return no items.`;

/** Reads a distributor bill (photo or PDF) into product lines with quantities. */
export function readInvoiceWithAI(buffer, mimeType) {
  return readFileWithAI(buffer, mimeType, INVOICE_SYSTEM, InvoiceSchema, 'Read this bill and list the products with quantities.');
}

export function describeAIError(err) {
  if (err instanceof Anthropic.AuthenticationError) return 'invalid ANTHROPIC_API_KEY';
  if (err instanceof Anthropic.RateLimitError) return 'AI rate limit reached';
  if (err instanceof Anthropic.APIError) return `AI API error ${err.status}: ${err.message}`;
  return err.message;
}
