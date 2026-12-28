import { env, assertRuntimeEnv } from './config/env.js';
import { pool } from './config/db.js';

assertRuntimeEnv();
const { createApp } = await import('./app.js');

const server = createApp().listen(env.port, () => console.log(`CompanyGPT API listening on :${env.port}`));

const shutdown = () => server.close(async () => { await pool.end(); process.exit(0); });
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
