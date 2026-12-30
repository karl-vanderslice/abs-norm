import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createApp } from './app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_PATH = path.resolve(__dirname, '..', 'data', 'norm-macdonald-live.json');

export function parsePort(raw, fallback = 8042) {
  if (raw === undefined || raw === null || raw === '') {
    return fallback;
  }
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) {
    throw new RangeError(`Invalid PORT: ${raw}`);
  }
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new RangeError(`PORT out of range (1-65535): ${raw}`);
  }
  return value;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let port;
  try {
    port = parsePort(process.env.PORT, 8042);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
  const publicBaseUrl = (process.env.PUBLIC_BASE_URL || `http://localhost:${port}`).replace(/\/+$/, '');
  const app = createApp({
    dataPath: DATA_PATH,
    publicBaseUrl
  });

  const server = app.listen(port, () => {
    console.log(`abs-norm listening on ${publicBaseUrl}`);
  });
  server.on('error', (err) => {
    console.error(`abs-norm failed to listen on port ${port}: ${err.message}`);
    process.exit(1);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
