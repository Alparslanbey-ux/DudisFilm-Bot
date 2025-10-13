import { promises as fs } from 'fs';
import path from 'path';
import { DATA_DIR } from './config.js';

function ensureDirExistsSync(dirPath) {
  try {
    // eslint-disable-next-line no-sync
    fs.mkdir(dirPath, { recursive: true });
  } catch {
    // ignore
  }
}

function getChatFilePath(chatId) {
  return path.resolve(DATA_DIR, `members-${chatId}.json`);
}

async function readJson(filePath, defaultValue) {
  try {
    const content = await fs.readFile(filePath, 'utf8');
    return JSON.parse(content);
  } catch (err) {
    return defaultValue;
  }
}

async function writeJson(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function normalizeUser(user) {
  return {
    id: user.id,
    username: user.username || null,
    firstName: user.first_name || null,
    lastName: user.last_name || null,
    isBot: Boolean(user.is_bot),
  };
}

export async function upsertMember(chatId, user) {
  const filePath = getChatFilePath(chatId);
  const data = await readJson(filePath, { chatId, membersById: {}, updatedAt: null });
  const normalized = normalizeUser(user);
  const existing = data.membersById[normalized.id];
  const changed = JSON.stringify(existing) !== JSON.stringify(normalized);
  if (changed) {
    data.membersById[normalized.id] = normalized;
    data.updatedAt = new Date().toISOString();
    await writeJson(filePath, data);
  }
  return { changed, filePath };
}

export async function upsertMembers(chatId, users) {
  const filePath = getChatFilePath(chatId);
  const data = await readJson(filePath, { chatId, membersById: {}, updatedAt: null });
  let changed = false;
  for (const user of users) {
    const normalized = normalizeUser(user);
    const existing = data.membersById[normalized.id];
    const isDifferent = JSON.stringify(existing) !== JSON.stringify(normalized);
    if (isDifferent) {
      data.membersById[normalized.id] = normalized;
      changed = true;
    }
  }
  if (changed) {
    data.updatedAt = new Date().toISOString();
    await writeJson(filePath, data);
  }
  return { changed, filePath };
}

export async function removeMember(chatId, userId) {
  const filePath = getChatFilePath(chatId);
  const data = await readJson(filePath, { chatId, membersById: {}, updatedAt: null });
  if (data.membersById[userId]) {
    delete data.membersById[userId];
    data.updatedAt = new Date().toISOString();
    await writeJson(filePath, data);
    return { changed: true, filePath };
  }
  return { changed: false, filePath };
}

export async function getAllMembers(chatId) {
  const filePath = getChatFilePath(chatId);
  const data = await readJson(filePath, { chatId, membersById: {}, updatedAt: null });
  return Object.values(data.membersById);
}

export { getChatFilePath };
