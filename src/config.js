import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');
// Allow overriding data directory (useful on Termux shared storage)
export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(ROOT_DIR, 'data');

export const BOT_TOKEN = process.env.BOT_TOKEN;
export const OWNER_TAG = process.env.OWNER_TAG || '@Neyebakiyonalo';
export const MEGA_EMAIL = process.env.MEGA_EMAIL || '';
export const MEGA_PASSWORD = process.env.MEGA_PASSWORD || '';
export const MEGA_FOLDER = process.env.MEGA_FOLDER || 'telegram-bot-members';

export function ensureBotTokenOrThrow() {
  if (!BOT_TOKEN) {
    throw new Error('BOT_TOKEN is not set in environment (.env)');
  }
}
