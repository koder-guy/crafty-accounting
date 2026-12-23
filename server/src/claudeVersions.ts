// Keeps each kind of Claude model (Opus, Sonnet, Haiku) on its newest version. Anthropic lists the
// models a key can use; a newer version is used only once it has read a sample invoice correctly,
// since a new model can refuse requests an older one took. Until then the one in use stays.
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { APP_NAME, CLAUDE_FAMILIES, type ClaudeFamily, type ModelVersion } from '@crafty/shared';
import { activeReader, claudeVersions, saveClaudeVersion } from './aiSettings';
import type { AppContext } from './context';
import type { InvoiceInput } from './invoiceReader';

const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

/** A model id's kind and version: claude-opus-5-6 is Opus 5.6. Null for anything else, such as a preview or a fast variant. */
export function parseClaudeModel(id: string): { family: ClaudeFamily; version: [number, number] } | null {
  // Older ids end in a date (claude-haiku-4-5-20251001), which isn't part of the version.
  const m = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id);
  const family = CLAUDE_FAMILIES.find((f) => f.id === m?.[1]);
  return m && family ? { family: family.id, version: [Number(m[2]), Number(m[3] ?? 0)] } : null;
}

const newer = (a: [number, number], b: [number, number]) => a[0] - b[0] || a[1] - b[1];

/** The models of a kind newer than the one in use, newest first. */
export function newerVersions(family: ClaudeFamily, current: string, models: ModelVersion[]): ModelVersion[] {
  const from = parseClaudeModel(current)?.version ?? [0, 0];
  return models
    .flatMap((m) => {
      const parsed = parseClaudeModel(m.id);
      return parsed?.family === family && newer(parsed.version, from) > 0 ? [{ model: { id: m.id, name: m.name }, version: parsed.version }] : [];
    })
    .sort((a, b) => newer(b.version, a.version))
    .map((m) => m.model);
}

const SAMPLE_DATE = '2026-03-14';
const SAMPLE_TOTAL_PENCE = 1800;

/** A made-up one-page invoice: nothing from the books is sent to try a model out. */
async function sampleInvoice(): Promise<InvoiceInput> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([400, 300]);
  const lines = ['Sample Supplies Ltd', 'INVOICE SAMPLE-1', 'Date: 14 March 2026', 'Glass beads, 2 packs    £15.00', 'Postage    £3.00', 'Total paid by card    £18.00'];
  lines.forEach((text, i) => page.drawText(text, { x: 40, y: 250 - i * 30, size: 14, font }));
  return {
    data: Buffer.from(await pdf.save()),
    mediaType: 'application/pdf',
    categories: [
      { id: 1, name: 'Cost of goods', hmrcCode: 'costOfGoods', isCustom: false },
      { id: 2, name: 'Office costs', hmrcCode: 'adminCosts', isCustom: false },
    ],
  };
}

export class ClaudeVersions {
  private checking: Promise<void> | null = null;
  private problem: string | null = null;

  constructor(private ctx: AppContext) {}

  /** Why the newest versions aren't in use, from the last check. */
  lastProblem(): string | null {
    return this.problem;
  }

  /** Looks for newer versions, if Claude reads the documents and has a key. Never throws. Concurrent callers share one check. */
  check(): Promise<void> {
    this.checking ??= this.doCheck().finally(() => {
      this.checking = null;
    });
    return this.checking;
  }

  private async doCheck(): Promise<void> {
    const reader = activeReader(this.ctx.db);
    const claude = this.ctx.readers.claude;
    if (reader?.provider !== 'claude' || !claude.listModels) return;
    const problems: string[] = [];
    try {
      const models = await claude.listModels(reader.apiKey);
      for (const { id: family } of CLAUDE_FAMILIES) {
        for (const candidate of newerVersions(family, claudeVersions(this.ctx.db)[family].id, models)) {
          try {
            const reading = await claude.readInvoice(reader.apiKey, candidate.id, await sampleInvoice());
            if (reading.date !== SAMPLE_DATE || reading.totalPence !== SAMPLE_TOTAL_PENCE) throw new Error('It misread the sample invoice.');
            saveClaudeVersion(this.ctx.db, family, candidate);
            break;
          } catch (err) {
            problems.push(`${candidate.name} is available but couldn't read a sample invoice, so it isn't used yet. ${(err as Error).message}`);
          }
        }
      }
    } catch (err) {
      problems.push(`Couldn't look for newer versions. ${(err as Error).message}`);
    }
    this.problem = problems.join(' ') || null;
    // Open settings pages show the versions now in use.
    this.ctx.liveUpdates.publish({ area: 'ai', by: APP_NAME }, null);
  }
}

/** Checks a minute after starting and then daily. Returns a stop function. */
export function startClaudeVersionChecks(ctx: AppContext): () => void {
  const first = setTimeout(() => void ctx.claudeVersions.check(), 60_000);
  first.unref();
  const timer = setInterval(() => void ctx.claudeVersions.check(), CHECK_EVERY_MS);
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
