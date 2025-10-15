import { promises as fs } from 'fs';
import { Storage } from 'megajs';
import path from 'path';
import { MEGA_EMAIL, MEGA_PASSWORD, MEGA_FOLDER } from './config.js';

let storagePromise = null;
const pendingTimersByKey = new Map();

async function getStorage() {
  if (!MEGA_EMAIL || !MEGA_PASSWORD) return null;
  if (!storagePromise) {
    storagePromise = (async () => {
      const storage = await new Storage({ email: MEGA_EMAIL, password: MEGA_PASSWORD, autologin: true }).ready;
      return storage;
    })();
  }
  return storagePromise;
}

async function uploadToRoot(storage, localFilePath, remoteFileName) {
  const buffer = await fs.readFile(localFilePath);
  const uploaded = await storage.upload({ name: remoteFileName, size: buffer.length }, buffer).complete;
  return uploaded;
}

export function queueUploadChatMembers(chatId, localFilePath) {
  const key = String(chatId);
  if (pendingTimersByKey.has(key)) {
    clearTimeout(pendingTimersByKey.get(key));
  }
  const timer = setTimeout(async () => {
    pendingTimersByKey.delete(key);
    try {
      const storage = await getStorage();
      if (!storage) return; // MEGA not configured
      const baseName = `${MEGA_FOLDER}-chat-${chatId}.json`;
      await uploadToRoot(storage, localFilePath, baseName);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('MEGA upload failed:', err?.message || err);
    }
  }, 5000); // debounce 5s
  pendingTimersByKey.set(key, timer);
}
