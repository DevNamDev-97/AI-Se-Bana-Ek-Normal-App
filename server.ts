import 'dotenv/config';
import { startStudioServer } from './server/index.ts';

startStudioServer().catch((err) => {
  console.error('Failed to start ShortsForge 2K Studio:', err);
  process.exit(1);
});
