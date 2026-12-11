// Prescription OCR with Tesseract (runs locally; downloads English language data on first use).
// Works well for printed / typed prescriptions. Handwriting needs a vision model
// (Google Vision, AWS Textract or an LLM) — swap extractText() for that later.
import path from 'node:path';
import { createWorker } from 'tesseract.js';
import { DATA_DIR } from '../db.js';

let workerPromise = null;

function getWorker() {
  if (!workerPromise) {
    workerPromise = createWorker('eng', 1, { cachePath: path.join(DATA_DIR, 'tesseract') }).catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

export async function extractText(filePath) {
  const worker = await getWorker();
  const { data } = await worker.recognize(filePath);
  return data.text || '';
}
