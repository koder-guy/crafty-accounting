// Saves a backup to the backup folder and exits: what install-docker.sh runs in the app's container
// before an update (node server/dist/backupNow.js). It runs beside the app, so it opens only what a
// backup needs: createContext would empty the temporary folder, where uploads in progress are.
// Prints the file's name, or the problem (exit code 1).
import path from 'node:path';
import { runAutoBackup } from './autoBackup';
import { loadConfig } from './config';
import type { AppContext } from './context';
import { openDatabase } from './db';

const config = loadConfig();
const dbFile = path.join(config.dataDir, 'crafty.db');
const db = openDatabase(dbFile);
const paths = { dbFile, uploadsDir: path.join(config.dataDir, 'uploads'), tmpDir: path.join(config.dataDir, 'tmp'), backupDir: config.backupDir };

const result = await runAutoBackup({ config, db, paths } as AppContext, { force: true });
db.close();
if (result.status === 'created') console.log(result.file);
else {
  console.error(result.error);
  process.exitCode = 1;
}
