import { APP_NAME, APP_VERSION } from '@crafty/shared';
import { createApp } from './app';
import { startClaudeVersionChecks } from './claudeVersions';
import { startAutoBackupScheduler } from './autoBackup';
import { loadConfig } from './config';
import { createContext } from './context';
import { startNotificationChecks } from './notifications';
import { importInstallerAddresses, writeTlsFiles } from './tlsCertificate';
import { startUpdateChecker } from './updates';

const config = loadConfig();
const ctx = createContext(config);
const app = createApp(ctx);

// Caddy reads the HTTPS certificate from files, kept in step with the database. A domain an
// installer asked for (CRAFTY_ADDRESSES) is added to the app's addresses first, on the first start;
// Caddy is already running then, so on the quick install the app restarts it to serve the name
// (the Docker installer restarts it itself).
try {
  const added = importInstallerAddresses(ctx);
  writeTlsFiles(ctx);
  if (added && config.tls.setup === 'restarts-itself') {
    ctx.restartCaddy(ctx).catch((err: Error) => console.error(`Restarting Caddy for the installer's address failed: ${err.message}`));
  }
} catch (err) {
  console.error((err as Error).message);
}

const stopScheduler = startAutoBackupScheduler(ctx);
const stopUpdateChecker = startUpdateChecker(ctx);
const stopNotificationChecks = startNotificationChecks(ctx);
const stopClaudeVersionChecks = startClaudeVersionChecks(ctx);
// Carry on reading any scanned documents left waiting, or mid-read when the server stopped.
ctx.scans.resume();

const listening = () => {
  const where = config.host ? `${config.host}:${config.port}` : `port ${config.port}`;
  console.log(`${APP_NAME} v${APP_VERSION} listening on ${where} (data: ${config.dataDir})`);
  if (!config.clientDist) console.log('Client build not found; serving the API only.');
};
// Without a host, Node picks all addresses (IPv6 and IPv4 where it can).
const server = config.host ? app.listen(config.port, config.host, listening) : app.listen(config.port, listening);

const shutdown = () => {
  stopScheduler();
  stopUpdateChecker();
  stopNotificationChecks();
  stopClaudeVersionChecks();
  ctx.liveUpdates.closeAll();
  server.close(() => {
    ctx.db.close();
    process.exit(0);
  });
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
