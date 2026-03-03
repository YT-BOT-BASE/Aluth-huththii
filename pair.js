const express = require('express');
const fs = require('fs-extra');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');
const router = express.Router();
const pino = require('pino');
const moment = require('moment-timezone');
const Jimp = require('jimp');
const crypto = require('crypto');
const axios = require('axios');
const FileType = require('file-type');
const fetch = require('node-fetch');
const { MongoClient } = require('mongodb');

const {
  default: makeWASocket,
  useMultiFileAuthState,
  delay,
  getContentType,
  makeCacheableSignalKeyStore,
  Browsers,
  jidNormalizedUser,
  downloadContentFromMessage,
  DisconnectReason
} = require('baileys');

// ==================== CONFIG ====================
const config = require('./config');

const BOT_NAME_FANCY = config.BOT_NAME;

// ==================== MONGO SETUP ====================
const MONGO_URI = process.env.MONGO_URI || 'mongodb+srv://Dileepa:dileepa321@cluster0.mrhh2p0.mongodb.net/';
const MONGO_DB = process.env.MONGO_DB || 'SOMINI_BOT';

let mongoClient, mongoDB;
let sessionsCol, numbersCol, adminsCol, newsletterCol, configsCol, autoReplyCol;

async function initMongo() {
  try {
    if (mongoClient && mongoClient.topology && mongoClient.topology.isConnected && mongoClient.topology.isConnected()) return;
  } catch(e){}
  
  mongoClient = new MongoClient(MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true });
  await mongoClient.connect();
  mongoDB = mongoClient.db(MONGO_DB);

  sessionsCol = mongoDB.collection('sessions');
  numbersCol = mongoDB.collection('numbers');
  adminsCol = mongoDB.collection('admins');
  newsletterCol = mongoDB.collection('newsletter_list');
  configsCol = mongoDB.collection('configs');
  autoReplyCol = mongoDB.collection('auto_reply');

  await sessionsCol.createIndex({ number: 1 }, { unique: true });
  await numbersCol.createIndex({ number: 1 }, { unique: true });
  await autoReplyCol.createIndex({ keyword: 1 }, { unique: true });
  
  console.log('✅ SO MINI BOT - MongoDB connected');
}

// ==================== MONGO HELPERS ====================
async function saveCredsToMongo(number, creds, keys = null) {
  try {
    await initMongo();
    const sanitized = number.replace(/[^0-9]/g, '');
    const doc = { number: sanitized, creds, keys, updatedAt: new Date() };
    await sessionsCol.updateOne({ number: sanitized }, { $set: doc }, { upsert: true });
    console.log(`✅ Saved creds for ${sanitized}`);
  } catch (e) { console.error('saveCredsToMongo error:', e); }
}

async function loadCredsFromMongo(number) {
  try {
    await initMongo();
    const sanitized = number.replace(/[^0-9]/g, '');
    const doc = await sessionsCol.findOne({ number: sanitized });
    return doc || null;
  } catch (e) { console.error('loadCredsFromMongo error:', e); return null; }
}

async function addNumberToMongo(number) {
  try {
    await initMongo();
    const sanitized = number.replace(/[^0-9]/g, '');
    await numbersCol.updateOne({ number: sanitized }, { $set: { number: sanitized } }, { upsert: true });
  } catch (e) { console.error('addNumberToMongo', e); }
}

async function getAllNumbersFromMongo() {
  try {
    await initMongo();
    const docs = await numbersCol.find({}).toArray();
    return docs.map(d => d.number);
  } catch (e) { console.error('getAllNumbersFromMongo', e); return []; }
}

async function setUserConfigInMongo(number, conf) {
  try {
    await initMongo();
    const sanitized = number.replace(/[^0-9]/g, '');
    await configsCol.updateOne({ number: sanitized }, { $set: { number: sanitized, config: conf, updatedAt: new Date() } }, { upsert: true });
  } catch (e) { console.error('setUserConfigInMongo', e); }
}

async function loadUserConfigFromMongo(number) {
  try {
    await initMongo();
    const sanitized = number.replace(/[^0-9]/g, '');
    const doc = await configsCol.findOne({ number: sanitized });
    return doc ? doc.config : null;
  } catch (e) { console.error('loadUserConfigFromMongo', e); return null; }
}

// ==================== AUTO REPLY DATABASE ====================
const autoReplyDB = {
  // Greetings
  'hello': '👋 Hello! Welcome to SO MINI BOT!\nHow can I help you today?',
  'hi': '✨ Hi there! Nice to meet you!',
  'hey': '🌟 Hey! What\'s up?',
  'good morning': '🌅 *Good Morning!*\nHave a wonderful day ahead!',
  'good afternoon': '☀️ *Good Afternoon!*\nHope you\'re having a great day!',
  'good evening': '🌆 *Good Evening!*\nEnjoy your evening!',
  'good night': '🌙 *Good Night!*\nSweet dreams!',
  
  // Bot Info
  'who are you': '🤖 I am *SO MINI BOT* - created by Shanuka Shameen',
  'your name': '✨ My name is *SO MINI BOT*',
  'what can you do': '📋 I can do many things!\nUse .menu to see all features',
  
  // Owner Info
  'owner': '👑 *Owner Information*\n\nName: Shanuka Shameen\nNumber: 94724389699\nRole: Creator & Developer',
  'creator': '✨ My creator is *Shanuka Shameen*',
  'shanuka': '👑 *Shanuka Shameen* is my owner!',
  'shameen': '👑 Owner: Shanuka Shameen',
  
  // Commands
  'menu': '📋 Use the buttons below to navigate through menus',
  'help': '🆘 Need help? Contact my owner: 94724389699',
  'support': '💬 Join our support group for help',
  
  // Fun Replies
  'love': '💗 *Love you too!* ❤️',
  'good': '😊 That\'s great to hear!',
  'thanks': '🙏 You\'re welcome! Happy to help!',
  'thank you': '💕 My pleasure!',
  'nice': '🌟 You\'re awesome!',
  'cool': '🔥 Yeah! Totally cool!',
  'awesome': '⚡ You\'re awesome too!',
  
  // Status
  'online': '🟢 Bot is online and ready!',
  'status': '🤖 *SO MINI BOT*\nVersion: 1.0.0\nStatus: Active\nUptime: 24/7',
  
  // Owner Number
  '94724389699': '👑 That\'s my owner *Shanuka Shameen*!',
  
  // Random
  'bot': '🤖 I am SO MINI BOT - your virtual assistant',
  'ai': '🧠 I have AI capabilities! Use .ai command',
  'music': '🎵 I can download music! Use .song command',
  'video': '🎥 I can download videos! Use .video command',
  'photo': '📸 I can search images! Use .img command',
  
  // Sinhala Replies
  'කොහොමද': '🌺 මම හොඳින්! ඔයා කොහොමද?',
  'සුභ උදෑසනක්': '🌅 *සුභ උදෑසනක්!* සුන්දර දවසක් වේවා!',
  'සුභ දවාලක්': '☀️ *සුභ දවාලක්!*',
  'සුභ රාත්‍රියක්': '🌙 *සුභ රාත්‍රියක්!* සුව නින්දක්!',
  'බොට්': '🤖 මම *SO MINI BOT* - Shanuka Shameen විසින් නිර්මාණය කරන ලදී',
  'අයිතිකරු': '👑 මගේ අයිතිකරු *Shanuka Shameen*',
  'ස්තුතියි': '🙏 ඔයාටත් ස්තුතියි!',
  'ආදරෙයි': '💗 මමත් ඔයාට ආදරෙයි!',
  'වැඩ': '🔧 මට පුළුවන් වැඩ ගොඩක් තියෙනවා! .menu බලන්න',
  'උදව්': '🆘 උදව් ඕන නම් Owner ට කතා කරන්න: 94724389699',
  'හොඳයි': '😊 හොඳයි නේද?',
  'ආයුබෝවන්': '🌸 ආයුබෝවන්! SO MINI BOT ට සාදරයෙන් පිළිගනිමු!'
};

// ==================== UTILS ====================
function formatMessage(title, content, footer) {
  return `*${title}*\n\n${content}\n\n> *${footer}*`;
}

function generateOTP() { 
  return Math.floor(100000 + Math.random() * 900000).toString(); 
}

function getSriLankaTimestamp() { 
  return moment().tz('Asia/Colombo').format('YYYY-MM-DD HH:mm:ss'); 
}

const activeSockets = new Map();
const socketCreationTime = new Map();
const otpStore = new Map();

// ==================== AUTO MESSENGER REPLY SYSTEM ====================
async function setupAutoMessengerReply(socket, sessionNumber) {
  socket.ev.on('messages.upsert', async ({ messages }) => {
    const msg = messages[0];
    if (!msg.message || msg.key.remoteJid === 'status@broadcast') return;

    try {
      // Load user config
      const userConfig = await loadUserConfigFromMongo(sessionNumber) || {};
      const autoReplyEnabled = userConfig.AUTO_MESSENGER_REPLY || config.AUTO_MESSENGER_REPLY || 'true';

      if (autoReplyEnabled === 'false') return;

      const from = msg.key.remoteJid;
      const isGroup = from.endsWith('@g.us');
      
      // Extract message text
      let messageText = '';
      const type = getContentType(msg.message);
      const actualMsg = (type === 'ephemeralMessage') ? msg.message.ephemeralMessage.message : msg.message;
      
      if (type === 'conversation') {
        messageText = actualMsg.conversation || '';
      } else if (type === 'extendedTextMessage') {
        messageText = actualMsg.extendedTextMessage?.text || '';
      } else if (type === 'imageMessage') {
        messageText = actualMsg.imageMessage?.caption || '';
      } else if (type === 'videoMessage') {
        messageText = actualMsg.videoMessage?.caption || '';
      }

      if (!messageText) return;

      // Don't reply to commands
      if (messageText.startsWith(config.PREFIX)) return;

      // Check for matches in auto reply database
      const lowerMsg = messageText.toLowerCase().trim();
      
      for (const [keyword, reply] of Object.entries(autoReplyDB)) {
        if (lowerMsg.includes(keyword) || lowerMsg === keyword) {
          
          // Time-based greeting enhancement
          const currentHour = new Date().getHours();
          let timeEmoji = '🌟';
          if (currentHour < 12) timeEmoji = '🌅';
          else if (currentHour < 18) timeEmoji = '☀️';
          else timeEmoji = '🌙';

          // Send auto reply with buttons
          await socket.sendMessage(from, {
            text: reply,
            footer: config.BOT_FOOTER,
            buttons: [
              { buttonId: `${config.PREFIX}menu`, buttonText: { displayText: "📋 MAIN MENU" }, type: 1 },
              { buttonId: `${config.PREFIX}owner`, buttonText: { displayText: "👑 OWNER" }, type: 1 }
            ],
            headerType: 1
          }, { quoted: msg });
          
          console.log(`✅ Auto reply sent for keyword: ${keyword}`);
          break;
        }
      }
    } catch (error) {
      console.error('Auto messenger reply error:', error);
    }
  });
}

// ==================== STATUS AUTO REACT SYSTEM ====================
async function setupStatusHandlers(socket, sessionNumber) {
  socket.ev.on('messages.upsert', async ({ messages }) => {
    const message = messages[0];
    if (!message?.key || message.key.remoteJid !== 'status@broadcast' || !message.key.participant) return;
    
    try {
      // Load user config
      let userConfig = await loadUserConfigFromMongo(sessionNumber) || {};
      
      let userEmojis = userConfig.AUTO_LIKE_EMOJI || config.AUTO_LIKE_EMOJI;
      let autoViewStatus = userConfig.AUTO_VIEW_STATUS !== undefined ? userConfig.AUTO_VIEW_STATUS : config.AUTO_VIEW_STATUS;
      let autoLikeStatus = userConfig.AUTO_LIKE_STATUS !== undefined ? userConfig.AUTO_LIKE_STATUS : config.AUTO_LIKE_STATUS;
      let autoRecording = userConfig.AUTO_RECORDING !== undefined ? userConfig.AUTO_RECORDING : config.AUTO_RECORDING;

      // Auto recording
      if (autoRecording === 'true') {
        await socket.sendPresenceUpdate("recording", message.key.remoteJid);
      }
      
      // Auto view status
      if (autoViewStatus === 'true') {
        try { 
          await socket.readMessages([message.key]); 
        } catch (error) { 
          console.error('Status view error:', error);
        }
      }
      
      // Auto like status
      if (autoLikeStatus === 'true') {
        const randomEmoji = userEmojis[Math.floor(Math.random() * userEmojis.length)];
        try {
          await socket.sendMessage(message.key.remoteJid, { 
            react: { text: randomEmoji, key: message.key } 
          }, { statusJidList: [message.key.participant] });
          console.log(`✅ Status reacted with ${randomEmoji}`);
        } catch (error) { 
          console.error('Status react error:', error);
        }
      }

    } catch (error) { 
      console.error('Status handler error:', error); 
    }
  });
}

// ==================== BUTTON-BASED MENU SYSTEM ====================
function setupCommandHandlers(socket, number) {
  socket.ev.on('messages.upsert', async ({ messages }) => {
    const msg = messages[0];
    if (!msg || !msg.message || msg.key.remoteJid === 'status@broadcast') return;

    const type = getContentType(msg.message);
    if (!msg.message) return;
    
    msg.message = (getContentType(msg.message) === 'ephemeralMessage') ? msg.message.ephemeralMessage.message : msg.message;

    const from = msg.key.remoteJid;
    const sender = from;
    const nowsender = msg.key.fromMe ? (socket.user.id.split(':')[0] + '@s.whatsapp.net' || socket.user.id) : (msg.key.participant || msg.key.remoteJid);
    const senderNumber = (nowsender || '').split('@')[0];
    const developers = config.OWNER_NUMBER;
    const botNumber = socket.user.id.split(':')[0];
    const isbot = botNumber.includes(senderNumber);
    const isOwner = isbot ? isbot : developers.includes(senderNumber);
    const isGroup = from.endsWith("@g.us");

    const body = (type === 'conversation') ? msg.message.conversation
      : (type === 'extendedTextMessage') ? msg.message.extendedTextMessage.text
      : (type === 'imageMessage' && msg.message.imageMessage.caption) ? msg.message.imageMessage.caption
      : (type === 'videoMessage' && msg.message.videoMessage.caption) ? msg.message.videoMessage.caption
      : (type === 'buttonsResponseMessage') ? msg.message.buttonsResponseMessage?.selectedButtonId
      : (type === 'listResponseMessage') ? msg.message.listResponseMessage?.singleSelectReply?.selectedRowId
      : (type === 'viewOnceMessage') ? (msg.message.viewOnceMessage?.message?.imageMessage?.caption || '') : '';

    if (!body || typeof body !== 'string') return;

    const prefix = config.PREFIX;
    const isCmd = body && body.startsWith && body.startsWith(prefix);
    const command = isCmd ? body.slice(prefix.length).trim().split(' ').shift().toLowerCase() : null;
    const args = body.trim().split(/ +/).slice(1);
    const q = args.join(' ');

    // ==================== BUTTON MENU COMMANDS ====================
    
    // MAIN MENU
    case 'menu':
    case 'start':
    case 'help': {
      try {
        await socket.sendMessage(sender, { react: { text: "🎉", key: msg.key } });

        const userCfg = await loadUserConfigFromMongo(number) || {};
        const botName = userCfg.botName || config.BOT_NAME;
        const logo = userCfg.logo || config.IMAGE_PATH;

        const text = `🤖 *${botName}*\n\n👑 *Owner*: Shanuka Shameen\n📞 *Number*: 94724389699\n📊 *Version*: ${config.BOT_VERSION}\n\n🔽 *Choose a category below:*`;

        const buttons = [
          { buttonId: `${prefix}download`, buttonText: { displayText: "📥 DOWNLOAD MENU" }, type: 1 },
          { buttonId: `${prefix}creative`, buttonText: { displayText: "🎨 CREATIVE MENU" }, type: 1 },
          { buttonId: `${prefix}tools`, buttonText: { displayText: "🛠️ TOOLS MENU" }, type: 1 },
          { buttonId: `${prefix}owner`, buttonText: { displayText: "👑 OWNER MENU" }, type: 1 },
          { buttonId: `${prefix}settings`, buttonText: { displayText: "⚙️ SETTINGS" }, type: 1 }
        ];

        await socket.sendMessage(sender, {
          image: { url: logo },
          caption: text,
          footer: config.BOT_FOOTER,
          buttons,
          headerType: 4
        }, { quoted: msg });
      } catch (e) {
        console.error('Menu error:', e);
      }
      break;
    }

    // DOWNLOAD MENU
    case 'download': {
      try {
        await socket.sendMessage(sender, { react: { text: "📥", key: msg.key } });

        const text = `📥 *DOWNLOAD MENU*\n\n` +
          `🎵 *Music*\n${prefix}song <name/link>\n` +
          `🎥 *Video*\n${prefix}video <name/link>\n` +
          `📱 *TikTok*\n${prefix}tiktok <url>\n` +
          `📘 *Facebook*\n${prefix}fb <url>\n` +
          `📸 *Instagram*\n${prefix}ig <url>\n` +
          `📦 *MediaFire*\n${prefix}mediafire <url>\n` +
          `📁 *Google Drive*\n${prefix}gdrive <url>\n` +
          `🎬 *YouTube*\n${prefix}yt <url>\n\n` +
          `Choose an option below:`;

        const buttons = [
          { buttonId: `${prefix}song`, buttonText: { displayText: "🎵 SONG" }, type: 1 },
          { buttonId: `${prefix}video`, buttonText: { displayText: "🎥 VIDEO" }, type: 1 },
          { buttonId: `${prefix}tiktok`, buttonText: { displayText: "📱 TIKTOK" }, type: 1 },
          { buttonId: `${prefix}menu`, buttonText: { displayText: "🔙 BACK" }, type: 1 }
        ];

        await socket.sendMessage(sender, {
          text,
          footer: config.BOT_FOOTER,
          buttons,
          headerType: 1
        }, { quoted: msg });
      } catch (e) {
        console.error('Download menu error:', e);
      }
      break;
    }

    // CREATIVE MENU
    case 'creative': {
      try {
        await socket.sendMessage(sender, { react: { text: "🎨", key: msg.key } });

        const text = `🎨 *CREATIVE MENU*\n\n` +
          `🤖 *AI Chat*\n${prefix}ai <message>\n` +
          `🖼️ *AI Image*\n${prefix}aiimg <prompt>\n` +
          `🎭 *Sticker*\n${prefix}sticker <reply>\n` +
          `📝 *Font*\n${prefix}font <text>\n` +
          `🌍 *Translate*\n${prefix}tr <lang> <text>\n` +
          `🎲 *Random*\n${prefix}random\n\n` +
          `Choose an option below:`;

        const buttons = [
          { buttonId: `${prefix}ai`, buttonText: { displayText: "🤖 AI CHAT" }, type: 1 },
          { buttonId: `${prefix}aiimg`, buttonText: { displayText: "🖼️ AI IMAGE" }, type: 1 },
          { buttonId: `${prefix}sticker`, buttonText: { displayText: "🎭 STICKER" }, type: 1 },
          { buttonId: `${prefix}menu`, buttonText: { displayText: "🔙 BACK" }, type: 1 }
        ];

        await socket.sendMessage(sender, {
          text,
          footer: config.BOT_FOOTER,
          buttons,
          headerType: 1
        }, { quoted: msg });
      } catch (e) {
        console.error('Creative menu error:', e);
      }
      break;
    }

    // TOOLS MENU
    case 'tools': {
      try {
        await socket.sendMessage(sender, { react: { text: "🛠️", key: msg.key } });

        const text = `🛠️ *TOOLS MENU*\n\n` +
          `🌤️ *Weather*\n${prefix}weather <city>\n` +
          `🧮 *Calculator*\n${prefix}calc <expression>\n` +
          `🔍 *Google*\n${prefix}google <query>\n` +
          `🔗 *Short URL*\n${prefix}short <url>\n` +
          `🐙 *GitHub*\n${prefix}github <username>\n` +
          `📊 *System*\n${prefix}system\n` +
          `⚡ *Ping*\n${prefix}ping\n\n` +
          `Choose an option below:`;

        const buttons = [
          { buttonId: `${prefix}weather`, buttonText: { displayText: "🌤️ WEATHER" }, type: 1 },
          { buttonId: `${prefix}calc`, buttonText: { displayText: "🧮 CALC" }, type: 1 },
          { buttonId: `${prefix}google`, buttonText: { displayText: "🔍 GOOGLE" }, type: 1 },
          { buttonId: `${prefix}menu`, buttonText: { displayText: "🔙 BACK" }, type: 1 }
        ];

        await socket.sendMessage(sender, {
          text,
          footer: config.BOT_FOOTER,
          buttons,
          headerType: 1
        }, { quoted: msg });
      } catch (e) {
        console.error('Tools menu error:', e);
      }
      break;
    }

    // OWNER MENU
    case 'owner': {
      try {
        await socket.sendMessage(sender, { react: { text: "👑", key: msg.key } });

        const text = `👑 *OWNER INFORMATION*\n\n` +
          `📛 *Name*: Shanuka Shameen\n` +
          `📞 *Number*: 94724389699\n` +
          `🤖 *Bot*: SO MINI BOT\n` +
          `📊 *Version*: ${config.BOT_VERSION}\n` +
          `💬 *Status*: Online\n\n` +
          `Select an option below:`;

        const buttons = [
          { buttonId: `${prefix}contact`, buttonText: { displayText: "📞 CONTACT" }, type: 1 },
          { buttonId: `${prefix}stats`, buttonText: { displayText: "📊 STATS" }, type: 1 },
          { buttonId: `${prefix}system`, buttonText: { displayText: "⚙️ SYSTEM" }, type: 1 },
          { buttonId: `${prefix}menu`, buttonText: { displayText: "🔙 BACK" }, type: 1 }
        ];

        await socket.sendMessage(sender, {
          text,
          footer: config.BOT_FOOTER,
          buttons,
          headerType: 1
        }, { quoted: msg });
      } catch (e) {
        console.error('Owner menu error:', e);
      }
      break;
    }

    // CONTACT OWNER
    case 'contact': {
      try {
        const vcard = 'BEGIN:VCARD\n' +
          'VERSION:3.0\n' +
          'FN:Shanuka Shameen\n' +
          'ORG:SO MINI BOT;\n' +
          'TEL;type=CELL;type=VOICE;waid=94724389699:+94 72 438 9699\n' +
          'END:VCARD';

        await socket.sendMessage(sender, {
          contacts: {
            displayName: 'Shanuka Shameen',
            contacts: [{ vcard }]
          }
        }, { quoted: msg });
      } catch (e) {
        console.error('Contact error:', e);
      }
      break;
    }

    // SYSTEM INFO
    case 'system':
    case 'stats': {
      try {
        const uptime = process.uptime();
        const days = Math.floor(uptime / 86400);
        const hours = Math.floor((uptime % 86400) / 3600);
        const minutes = Math.floor((uptime % 3600) / 60);
        const seconds = Math.floor(uptime % 60);

        const text = `⚙️ *SYSTEM INFORMATION*\n\n` +
          `🤖 *Bot*: SO MINI BOT\n` +
          `👑 *Owner*: Shanuka Shameen\n` +
          `📊 *Version*: ${config.BOT_VERSION}\n` +
          `⏱️ *Uptime*: ${days}d ${hours}h ${minutes}m ${seconds}s\n` +
          `🟢 *Status*: Online\n` +
          `📱 *Active Sessions*: ${activeSockets.size}\n` +
          `💾 *Memory*: ${(process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2)} MB\n\n` +
          `> ${config.BOT_FOOTER}`;

        await socket.sendMessage(sender, {
          image: { url: config.IMAGE_PATH },
          caption: text,
          footer: config.BOT_FOOTER,
          buttons: [
            { buttonId: `${prefix}menu`, buttonText: { displayText: "📋 MENU" }, type: 1 },
            { buttonId: `${prefix}ping`, buttonText: { displayText: "⚡ PING" }, type: 1 }
          ],
          headerType: 4
        }, { quoted: msg });
      } catch (e) {
        console.error('System error:', e);
      }
      break;
    }

    // PING
    case 'ping': {
      try {
        const start = Date.now();
        await socket.sendMessage(sender, { text: '⚡ *Pinging...*' }, { quoted: msg });
        const end = Date.now();
        const latency = end - start;

        await socket.sendMessage(sender, {
          text: `⚡ *PONG!*\n📊 *Latency*: ${latency}ms\n🟢 *Status*: Online`,
          footer: config.BOT_FOOTER,
          buttons: [
            { buttonId: `${prefix}menu`, buttonText: { displayText: "📋 MENU" }, type: 1 },
            { buttonId: `${prefix}system`, buttonText: { displayText: "⚙️ SYSTEM" }, type: 1 }
          ],
          headerType: 1
        }, { quoted: msg });
      } catch (e) {
        console.error('Ping error:', e);
      }
      break;
    }

    // SETTINGS MENU
    case 'settings':
    case 'setting': {
      try {
        const userCfg = await loadUserConfigFromMongo(number) || {};
        
        const text = `⚙️ *SETTINGS MENU*\n\n` +
          `📝 *Prefix*: ${userCfg.PREFIX || config.PREFIX}\n` +
          `👁️ *Auto Status*: ${userCfg.AUTO_VIEW_STATUS || config.AUTO_VIEW_STATUS}\n` +
          `❤️ *Auto React*: ${userCfg.AUTO_LIKE_STATUS || config.AUTO_LIKE_STATUS}\n` +
          `💬 *Auto Reply*: ${userCfg.AUTO_MESSENGER_REPLY || config.AUTO_MESSENGER_REPLY}\n` +
          `🎤 *Auto Record*: ${userCfg.AUTO_RECORDING || config.AUTO_RECORDING}\n` +
          `⌨️ *Auto Type*: ${userCfg.AUTO_TYPING || config.AUTO_TYPING}\n\n` +
          `Choose setting to change:`;

        const buttons = [
          { buttonId: `${prefix}autoreply`, buttonText: { displayText: "💬 AUTO REPLY" }, type: 1 },
          { buttonId: `${prefix}autoreact`, buttonText: { displayText: "❤️ AUTO REACT" }, type: 1 },
          { buttonId: `${prefix}autotype`, buttonText: { displayText: "⌨️ AUTO TYPE" }, type: 1 },
          { buttonId: `${prefix}menu`, buttonText: { displayText: "🔙 BACK" }, type: 1 }
        ];

        await socket.sendMessage(sender, {
          text,
          footer: config.BOT_FOOTER,
          buttons,
          headerType: 1
        }, { quoted: msg });
      } catch (e) {
        console.error('Settings error:', e);
      }
      break;
    }

    // AUTO REPLY TOGGLE
    case 'autoreply': {
      try {
        const userCfg = await loadUserConfigFromMongo(number) || {};
        const current = userCfg.AUTO_MESSENGER_REPLY || config.AUTO_MESSENGER_REPLY;
        const newValue = current === 'true' ? 'false' : 'true';
        
        userCfg.AUTO_MESSENGER_REPLY = newValue;
        await setUserConfigInMongo(number, userCfg);

        await socket.sendMessage(sender, {
          text: `✅ *Auto Messenger Reply ${newValue === 'true' ? 'ENABLED' : 'DISABLED'}*`,
          footer: config.BOT_FOOTER,
          buttons: [
            { buttonId: `${prefix}settings`, buttonText: { displayText: "⚙️ SETTINGS" }, type: 1 }
          ],
          headerType: 1
        }, { quoted: msg });
      } catch (e) {
        console.error('Auto reply toggle error:', e);
      }
      break;
    }

    // AUTO REACT TOGGLE
    case 'autoreact': {
      try {
        const userCfg = await loadUserConfigFromMongo(number) || {};
        const current = userCfg.AUTO_LIKE_STATUS || config.AUTO_LIKE_STATUS;
        const newValue = current === 'true' ? 'false' : 'true';
        
        userCfg.AUTO_LIKE_STATUS = newValue;
        await setUserConfigInMongo(number, userCfg);

        await socket.sendMessage(sender, {
          text: `✅ *Auto Status React ${newValue === 'true' ? 'ENABLED' : 'DISABLED'}*`,
          footer: config.BOT_FOOTER,
          buttons: [
            { buttonId: `${prefix}settings`, buttonText: { displayText: "⚙️ SETTINGS" }, type: 1 }
          ],
          headerType: 1
        }, { quoted: msg });
      } catch (e) {
        console.error('Auto react toggle error:', e);
      }
      break;
    }

    // AUTO TYPE TOGGLE
    case 'autotype': {
      try {
        const userCfg = await loadUserConfigFromMongo(number) || {};
        const current = userCfg.AUTO_TYPING || config.AUTO_TYPING;
        const newValue = current === 'true' ? 'false' : 'true';
        
        userCfg.AUTO_TYPING = newValue;
        await setUserConfigInMongo(number, userCfg);

        await socket.sendMessage(sender, {
          text: `✅ *Auto Typing ${newValue === 'true' ? 'ENABLED' : 'DISABLED'}*`,
          footer: config.BOT_FOOTER,
          buttons: [
            { buttonId: `${prefix}settings`, buttonText: { displayText: "⚙️ SETTINGS" }, type: 1 }
          ],
          headerType: 1
        }, { quoted: msg });
      } catch (e) {
        console.error('Auto type toggle error:', e);
      }
      break;
    }

    // DEFAULT HANDLER - Show menu for unknown commands
    default: {
      if (isCmd) {
        await socket.sendMessage(sender, {
          text: `❌ Command *${command}* not found!\n\nUse ${prefix}menu to see available commands.`,
          footer: config.BOT_FOOTER,
          buttons: [
            { buttonId: `${prefix}menu`, buttonText: { displayText: "📋 MENU" }, type: 1 }
          ],
          headerType: 1
        }, { quoted: msg });
      }
    }
  });
}

// ==================== PAIRING FUNCTION ====================
async function SO_MINI_Pair(number, res) {
  const sanitizedNumber = number.replace(/[^0-9]/g, '');
  const sessionPath = path.join(os.tmpdir(), `session_${sanitizedNumber}`);
  
  await initMongo().catch(()=>{});
  
  // Load from Mongo
  try {
    const mongoDoc = await loadCredsFromMongo(sanitizedNumber);
    if (mongoDoc && mongoDoc.creds) {
      fs.ensureDirSync(sessionPath);
      fs.writeFileSync(path.join(sessionPath, 'creds.json'), JSON.stringify(mongoDoc.creds, null, 2));
      if (mongoDoc.keys) fs.writeFileSync(path.join(sessionPath, 'keys.json'), JSON.stringify(mongoDoc.keys, null, 2));
      console.log('✅ Loaded creds from MongoDB');
    }
  } catch (e) { console.warn('Mongo load failed', e); }

  const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
  const logger = pino({ level: process.env.NODE_ENV === 'production' ? 'fatal' : 'debug' });

  try {
    const socket = makeWASocket({
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
      printQRInTerminal: false,
      logger,
      browser: ["SO MINI BOT", "Chrome", "1.0.0"]
    });

    socketCreationTime.set(sanitizedNumber, Date.now());

    // Setup all handlers
    setupStatusHandlers(socket, sanitizedNumber);
    setupCommandHandlers(socket, sanitizedNumber);
    setupAutoMessengerReply(socket, sanitizedNumber);
    setupAutoRestart(socket, sanitizedNumber);

    if (!socket.authState.creds.registered) {
      let retries = config.MAX_RETRIES;
      let code;
      while (retries > 0) {
        try { 
          await delay(1500); 
          code = await socket.requestPairingCode(sanitizedNumber); 
          break;
        } catch (error) { 
          retries--; 
          await delay(2000); 
        }
      }
      if (!res.headersSent) res.send({ code });
    }

    // Save creds to Mongo
    socket.ev.on('creds.update', async () => {
      try {
        await saveCreds();
        const credsPath = path.join(sessionPath, 'creds.json');
        if (fs.existsSync(credsPath)) {
          const fileContent = await fs.readFile(credsPath, 'utf8');
          if (fileContent && fileContent.trim()) {
            try {
              const credsObj = JSON.parse(fileContent);
              const keysObj = state.keys || null;
              await saveCredsToMongo(sanitizedNumber, credsObj, keysObj);
            } catch (parseError) {
              console.error('JSON parse error:', parseError);
            }
          }
        }
      } catch (err) { 
        console.error('Failed saving creds:', err);
      }
    });

    socket.ev.on('connection.update', async (update) => {
      const { connection } = update;
      if (connection === 'open') {
        try {
          await delay(3000);
          const userJid = jidNormalizedUser(socket.user.id);
          
          activeSockets.set(sanitizedNumber, socket);
          
          // Send welcome message
          const welcomeMsg = `🤖 *SO MINI BOT - Connected!*\n\n` +
            `👑 *Owner*: Shanuka Shameen\n` +
            `📞 *Number*: 94724389699\n` +
            `📊 *Version*: ${config.BOT_VERSION}\n` +
            `🕒 *Time*: ${getSriLankaTimestamp()}\n\n` +
            `✅ *Auto Messenger Reply*: Active\n` +
            `✅ *Status Auto React*: Active\n\n` +
            `Use .menu to see all commands!`;

          await socket.sendMessage(userJid, {
            image: { url: config.IMAGE_PATH },
            caption: welcomeMsg,
            footer: config.BOT_FOOTER,
            buttons: [
              { buttonId: `${config.PREFIX}menu`, buttonText: { displayText: "📋 MAIN MENU" }, type: 1 },
              { buttonId: `${config.PREFIX}owner`, buttonText: { displayText: "👑 OWNER" }, type: 1 }
            ],
            headerType: 4
          });

          await addNumberToMongo(sanitizedNumber);

        } catch (e) { 
          console.error('Connection open error:', e); 
        }
      }
    });

    activeSockets.set(sanitizedNumber, socket);

  } catch (error) {
    console.error('Pairing error:', error);
    socketCreationTime.delete(sanitizedNumber);
    if (!res.headersSent) res.status(503).send({ error: 'Service Unavailable' });
  }
}

// ==================== AUTO RESTART ====================
function setupAutoRestart(socket, number) {
  socket.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode
                         || lastDisconnect?.error?.statusCode
                         || (lastDisconnect?.error && lastDisconnect.error.toString().includes('401') ? 401 : undefined);
      const isLoggedOut = statusCode === 401
                          || (lastDisconnect?.error && lastDisconnect.error.code === 'AUTHENTICATION')
                          || (lastDisconnect?.error && String(lastDisconnect.error).toLowerCase().includes('logged out'))
                          || (lastDisconnect?.reason === DisconnectReason?.loggedOut);
      
      if (isLoggedOut) {
        console.log(`User ${number} logged out. Cleaning up...`);
        activeSockets.delete(number.replace(/[^0-9]/g,''));
        socketCreationTime.delete(number.replace(/[^0-9]/g,''));
      } else {
        console.log(`Connection closed for ${number}. Reconnecting...`);
        await delay(10000);
        activeSockets.delete(number.replace(/[^0-9]/g,''));
        socketCreationTime.delete(number.replace(/[^0-9]/g,''));
        const mockRes = { headersSent:false, send:() => {}, status: () => mockRes };
        await SO_MINI_Pair(number, mockRes);
      }
    }
  });
}

// ==================== API ENDPOINTS ====================

// Main pairing endpoint
router.get('/', async (req, res) => {
  const { number } = req.query;
  if (!number) return res.status(400).send({ error: 'Number is required' });
  
  const sanitized = number.replace(/[^0-9]/g, '');
  if (activeSockets.has(sanitized)) {
    return res.status(200).send({ status: 'already_connected', message: 'Bot already connected' });
  }
  
  await SO_MINI_Pair(number, res);
});

// Active sessions
router.get('/active', (req, res) => {
  res.status(200).send({ 
    botName: config.BOT_NAME,
    owner: 'Shanuka Shameen',
    count: activeSockets.size, 
    numbers: Array.from(activeSockets.keys()),
    timestamp: getSriLankaTimestamp() 
  });
});

// Ping
router.get('/ping', (req, res) => {
  res.status(200).send({ 
    status: 'active', 
    botName: config.BOT_NAME,
    owner: 'Shanuka Shameen',
    message: 'SO MINI BOT is running!',
    activeSessions: activeSockets.size 
  });
});

// Connect all saved numbers
router.get('/connect-all', async (req, res) => {
  try {
    const numbers = await getAllNumbersFromMongo();
    if (!numbers || numbers.length === 0) {
      return res.status(404).send({ error: 'No numbers found' });
    }
    
    const results = [];
    for (const number of numbers) {
      if (activeSockets.has(number)) { 
        results.push({ number, status: 'already_connected' }); 
        continue; 
      }
      const mockRes = { headersSent: false, send: () => {}, status: () => mockRes };
      await SO_MINI_Pair(number, mockRes);
      results.push({ number, status: 'connection_initiated' });
      await delay(1000);
    }
    
    res.status(200).send({ status: 'success', connections: results });
  } catch (error) { 
    console.error('Connect all error:', error); 
    res.status(500).send({ error: 'Failed to connect all bots' }); 
  }
});

// Auto reply stats
router.get('/auto-reply-stats', (req, res) => {
  res.status(200).send({
    totalKeywords: Object.keys(autoReplyDB).length,
    keywords: Object.keys(autoReplyDB)
  });
});

module.exports = router;