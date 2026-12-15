import { configuration, logger } from './common.mjs';
import { WindowsHost, HotelOSManager } from './manager.mjs';
import { exclusivePipe, rootKey } from './runtime-control.mjs';

const action = process.argv[2];
if (!['start', 'stop', 'status'].includes(action)) throw new Error('Use start, stop or status.');
const config = await configuration(); const log = await logger('startup', config.env, undefined, true);
let release;
try {
  if (action !== 'status') {
    try { release = await exclusivePipe(`${rootKey}-operation`); }
    catch { log.write('Another HotelOS START/STOP operation is already in progress. No duplicate started.'); process.exitCode = 2; }
  }
  if (!process.exitCode) {
    log.write(`HotelOS ${action.toUpperCase()}`);
    const manager = new HotelOSManager(new WindowsHost(config, log), log, { openBrowser: !process.argv.includes('--no-browser') });
    process.exitCode = await manager[action](config.botConfigured);
  }
} catch (error) { log.write(`FAILED: ${error.message}. Services are NOT all ready; check separate sanitized logs. Nothing was reset or force-killed.`); process.exitCode = 1; }
finally { await release?.(); await log.flush(); }
