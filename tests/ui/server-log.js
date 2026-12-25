/* After the last test: an error the server logged fails the run, even when no page showed it. */
const fs = require('fs');

module.exports = async () => {
  const log = fs.readFileSync(process.env.IPMS_TEST_LOG, 'utf-8');
  if (log.includes('Traceback')) throw new Error(`the server logged an error:\n${log.slice(-6000)}`);
};
