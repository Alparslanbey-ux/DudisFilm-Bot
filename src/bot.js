import { Telegraf } from 'telegraf';
import { BOT_TOKEN, OWNER_TAG, ensureBotTokenOrThrow } from './config.js';
import { upsertMember, upsertMembers, getAllMembers, getChatFilePath } from './storage.js';
import { queueUploadChatMembers } from './megaSync.js';

ensureBotTokenOrThrow();

const bot = new Telegraf(BOT_TOKEN);

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isGroupChat(ctx) {
  const type = ctx.chat?.type;
  return type === 'group' || type === 'supergroup';
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function mentionHtmlForUser(user) {
  const display = escapeHtml([user.firstName, user.lastName].filter(Boolean).join(' ') || user.username || 'kullanıcı');
  return `<a href="tg://user?id=${user.id}">${display}</a>`;
}

async function ensureAdmin(ctx, silent = false) {
  const chatId = ctx.chat.id;
  const userId = ctx.from.id;
  try {
    const member = await ctx.telegram.getChatMember(chatId, userId);
    const status = member?.status;
    const isAdmin = status === 'creator' || status === 'administrator';
    if (!isAdmin && !silent) {
      await ctx.reply('Bu komutu sadece yöneticiler kullanabilir.');
    }
    return isAdmin;
  } catch (err) {
    if (!silent) await ctx.reply('Yetki kontrolü yapılamadı.');
    return false;
  }
}

async function recordFromContext(ctx) {
  try {
    if (!isGroupChat(ctx)) return;
    const user = ctx.from;
    if (!user) return;
    const { changed, filePath } = await upsertMember(ctx.chat.id, user);
    if (changed) {
      queueUploadChatMembers(ctx.chat.id, filePath);
    }
  } catch {
    // ignore recording errors
  }
}

bot.start(async (ctx) => {
  const isGroup = isGroupChat(ctx);
  const commands = [
    '/utag <mesaj> — üyeleri tek tek etiketler',
    '/utag5 <mesaj> — üyeleri 5\'li gruplar halinde etiketler',
    '/atag <mesaj> — adminleri tek tek etiketler',
  ];
  const welcome = [
    '<b>Merhaba!</b> Grup etiketleme botuna hoş geldiniz.',
    '',
    `<b>Sahip:</b> ${OWNER_TAG}`,
    '<b>Komutlar:</b>',
    commands.map((c) => `• ${c}`).join('\n'),
    '',
    'Bot yalnızca admin/yöneticilerin komutlarıyla çalışır.',
  ].join('\n');

  if (isGroup) {
    await ctx.replyWithHTML(welcome);
  } else {
    await ctx.replyWithHTML(welcome + '\n\nLütfen botu bir gruba ekleyin.');
  }
});

bot.help(async (ctx) => {
  return bot.handleUpdate({ ...ctx.update, message: { ...ctx.message, text: '/start' } });
});

bot.on('new_chat_members', async (ctx) => {
  if (!isGroupChat(ctx)) return;
  const newMembers = ctx.message?.new_chat_members || [];
  if (newMembers.length === 0) return;
  await upsertMembers(ctx.chat.id, newMembers);
  const filePath = getChatFilePath(ctx.chat.id);
  queueUploadChatMembers(ctx.chat.id, filePath);
  const names = newMembers
    .map((u) => ({ id: u.id, username: u.username, firstName: u.first_name, lastName: u.last_name }))
    .map(mentionHtmlForUser)
    .join(', ');
  await ctx.replyWithHTML(`Gruba hoş geldiniz: ${names}`);
});

bot.on('left_chat_member', async (ctx) => {
  // We keep history; optional removal can be implemented if needed.
});

bot.on('message', async (ctx) => {
  await recordFromContext(ctx);
});

async function tagUsersSequentially(ctx, users, messageText, perMessageCount = 1) {
  const chatId = ctx.chat.id;
  const adminOk = await ensureAdmin(ctx);
  if (!adminOk) return;
  const start = Date.now();
  const validUsers = users.filter((u) => !u.isBot);
  if (validUsers.length === 0) {
    await ctx.reply('Etiketlenecek uygun üye bulunamadı.');
    return;
  }
  const chunks = [];
  for (let i = 0; i < validUsers.length; i += perMessageCount) {
    chunks.push(validUsers.slice(i, i + perMessageCount));
  }
  for (const group of chunks) {
    const mentions = group.map(mentionHtmlForUser).join(' ');
    const html = `${escapeHtml(messageText)}\n${mentions}`;
    await ctx.replyWithHTML(html, { disable_web_page_preview: true });
    await delay(500); // 0.5s between sends
  }
  const end = Date.now();
  const elapsedSec = ((end - start) / 1000).toFixed(1);
  const commander = { id: ctx.from.id, firstName: ctx.from.first_name, lastName: ctx.from.last_name, username: ctx.from.username };
  await ctx.replyWithHTML(`Etiketleme bitti. ${mentionHtmlForUser(commander)} — Süre: ${elapsedSec}s`);
}

bot.command('utag', async (ctx) => {
  if (!isGroupChat(ctx)) return ctx.reply('Bu komut sadece gruplarda çalışır.');
  const text = ctx.message?.text || '';
  const args = text.split(' ').slice(1).join(' ').trim();
  const messageText = args || 'Merhaba!';
  const members = await getAllMembers(ctx.chat.id);
  await tagUsersSequentially(ctx, members, messageText, 1);
});

bot.command('utag5', async (ctx) => {
  if (!isGroupChat(ctx)) return ctx.reply('Bu komut sadece gruplarda çalışır.');
  const text = ctx.message?.text || '';
  const args = text.split(' ').slice(1).join(' ').trim();
  const messageText = args || 'Merhaba!';
  const members = await getAllMembers(ctx.chat.id);
  await tagUsersSequentially(ctx, members, messageText, 5);
});

bot.command('atag', async (ctx) => {
  if (!isGroupChat(ctx)) return ctx.reply('Bu komut sadece gruplarda çalışır.');
  const adminOk = await ensureAdmin(ctx);
  if (!adminOk) return;
  const text = ctx.message?.text || '';
  const args = text.split(' ').slice(1).join(' ').trim();
  const messageText = args || 'Duyuru:';
  const admins = await ctx.telegram.getChatAdministrators(ctx.chat.id);
  const users = admins.map((a) => ({ id: a.user.id, firstName: a.user.first_name, lastName: a.user.last_name, username: a.user.username, isBot: a.user.is_bot }));
  await tagUsersSequentially(ctx, users, messageText, 1);
});

// Set bot command list for clients
(async () => {
  try {
    await bot.telegram.setMyCommands([
      { command: 'utag', description: 'Üyeleri tek tek etiketle' },
      { command: 'utag5', description: 'Üyeleri 5\'li şekilde etiketle' },
      { command: 'atag', description: 'Adminleri etiketle' },
      { command: 'start', description: 'Karşılama ve komutlar' },
      { command: 'help', description: 'Yardım' },
    ]);
  } catch {
    // ignore
  }
})();

bot.launch({
  allowedUpdates: ['message', 'chat_member', 'my_chat_member'],
});

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
