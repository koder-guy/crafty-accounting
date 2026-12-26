// Documents scanned in bulk, waiting to be checked (Expenses → Scan documents). The list stays
// available without an AI key, so what's there can still be checked; adding and retrying need one.
import fs from 'node:fs';
import path from 'node:path';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { ScanList } from '@crafty/shared';
import type { AppContext } from '../context';
import { activeReader, getAiSettings } from '../aiSettings';
import { ALLOWED_EXTENSIONS, createUploader, decodeUploadName, documentPath, ensureSpaceFor, sendStoredFile, uploadSpace } from '../documents';
import { HttpError, parseId, parseWith } from '../http';
import { syncScansNotification } from '../notifications';
import { addScan, deleteScan, deleteScans, fillFingerprints, getScan, getScanRow, listScans, scanProblem } from '../scans';

const deleteManySchema = z.object({ ids: z.array(z.number().int().positive()).min(1).max(100_000) });

export function scansRouter(ctx: AppContext): Router {
  const router = Router();
  const upload = createUploader(ctx);
  const needsKey: RequestHandler = (_req, _res, next) => (activeReader(ctx.db) ? next() : next(new HttpError(404, 'Not found')));

  router.get('/', (_req, res) => {
    // Picks up anything left waiting, e.g. after a key was saved again.
    ctx.scans.kick();
    fillFingerprints(ctx);
    syncScansNotification(ctx);
    const list: ScanList = {
      scans: listScans(ctx.db),
      aiConfigured: activeReader(ctx.db) !== null,
      aiProvider: getAiSettings(ctx.db).provider,
      maxUploadBytes: ctx.config.maxUploadMb * 1024 * 1024,
      space: uploadSpace(ctx),
    };
    res.json(list);
  });

  router.get('/:id', (req, res) => {
    const scan = getScan(ctx.db, parseId(req.params.id));
    if (!scan) throw new HttpError(404, 'That document has already been saved or discarded');
    res.json(scan);
  });

  router.get('/:id/file', (req, res) => {
    const row = getScanRow(ctx.db, parseId(req.params.id));
    if (!row) throw new HttpError(404, 'That document has already been saved or discarded');
    const file = documentPath(ctx, row.filename);
    if (!fs.existsSync(file)) throw new HttpError(404, 'The file is missing from storage');
    res.setHeader('Content-Type', ALLOWED_EXTENSIONS[path.extname(row.filename)] ?? 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(row.original_name)}`);
    sendStoredFile(res, file);
  });

  // One file per request, so the page can show progress and carry on past a file that fails.
  router.post('/', needsKey, upload.single('document'), (req, res) => {
    const file = req.file;
    if (!file) throw new HttpError(400, 'Choose a document to scan');
    // The upload is already in the temporary folder on the same disk; moving it in takes no more room.
    ensureSpaceFor(ctx, 0);
    const scan = addScan(ctx, { path: file.path, originalName: decodeUploadName(file.originalname), size: file.size }, req.user!.name);
    ctx.scans.kick();
    res.status(201).json(scan);
  });

  router.post('/:id/retry', needsKey, (req, res) => {
    const row = getScanRow(ctx.db, parseId(req.params.id));
    if (!row) throw new HttpError(404, 'That document has already been saved or discarded');
    if (row.status !== 'failed') throw new HttpError(409, 'Only a document that couldn\'t be read can be read again');
    const problem = scanProblem(ctx.db, row.original_name, row.size_bytes);
    if (problem) throw new HttpError(422, problem);
    ctx.db.prepare("UPDATE scans SET status = 'waiting', error = NULL WHERE id = ?").run(row.id);
    ctx.scans.kick();
    res.json(getScan(ctx.db, row.id));
  });

  // Delete all: by id, so one added since the list was shown is kept.
  router.post('/delete', (req, res) => {
    res.json({ deleted: deleteScans(ctx, parseWith(deleteManySchema, req.body).ids) });
  });

  router.delete('/:id', (req, res) => {
    deleteScan(ctx, parseId(req.params.id));
    res.status(204).end();
  });

  return router;
}
