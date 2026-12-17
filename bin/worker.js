'use strict';
/**
 * Background worker (video processing, email queue, reminders, housekeeping).
 *   node bin/worker.js           one pass (run from cron every minute)
 *   node bin/worker.js --loop    keep running (every 30 s)
 */
const { Db } = require('./_boot');
const { tick } = require('../src/worker');

(async () => {
  const loop = process.argv.includes('--loop');
  do {
    const lines = await tick();
    lines.forEach((l) => console.log(l));
    if (loop) await new Promise((r) => setTimeout(r, 30000));
  } while (loop);
  await Db.close();
})();
