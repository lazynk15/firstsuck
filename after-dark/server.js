// After Dark — an 18+ creator platform with real-time chat and AI companions.
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const http = require('node:http');
const { DatabaseSync } = require('node:sqlite');
const express = require('express');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;
const MIN_AGE = 18;
const UPLOAD_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ---------- Database ----------
const db = new DatabaseSync(process.env.DB_PATH || path.join(__dirname, 'after-dark.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  dob TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  banned INTEGER NOT NULL DEFAULT 0,
  is_creator INTEGER NOT NULL DEFAULT 0,
  display_name TEXT,
  bio TEXT,
  tags TEXT,
  price REAL,
  avatar_color TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS follows (
  follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (follower_id, creator_id)
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  room TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room, id);
CREATE TABLE IF NOT EXISTS blocks (
  blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (blocker_id, blocked_id)
);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  caption TEXT,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS companions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  appearance TEXT,
  personality TEXT,
  greeting TEXT,
  avatar_color TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS companion_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  companion_id INTEGER NOT NULL REFERENCES companions(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`);

const q = (sql) => db.prepare(sql);
const now = () => Date.now();

function ageFromDob(dob) {
  const d = new Date(dob + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return -1;
  const t = new Date();
  let age = t.getUTCFullYear() - d.getUTCFullYear();
  const m = t.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && t.getUTCDate() < d.getUTCDate())) age--;
  return age;
}

const COLORS = ['#ff4d8d', '#a855f7', '#f97316', '#06b6d4', '#22c55e', '#eab308', '#ef4444', '#6366f1'];
const pickColor = () => COLORS[crypto.randomInt(COLORS.length)];

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    isAdmin: !!u.is_admin,
    isCreator: !!u.is_creator,
    displayName: u.display_name || u.username,
    bio: u.bio || '',
    tags: u.tags ? u.tags.split(',').filter(Boolean) : [],
    price: u.price,
    avatarColor: u.avatar_color || '#a855f7',
  };
}

function isBlockedEitherWay(a, b) {
  return !!q('SELECT 1 FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)').get(a, b, b, a);
}

const dmRoom = (a, b) => `dm:${Math.min(a, b)}:${Math.max(a, b)}`;
const clean = (s, max) => String(s ?? '').trim().slice(0, max);

// ---------- App ----------
const app = express();
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

function userFromToken(token) {
  if (!token) return null;
  const u = q('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').get(token);
  return u && !u.banned ? u : null;
}

app.use((req, _res, next) => {
  req.user = userFromToken(req.cookies.sid);
  next();
});

const auth = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Log in first.' }));
const admin = (req, res, next) => (req.user?.is_admin ? next() : res.status(403).json({ error: 'Admins only.' }));

function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  q('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, userId, now());
  res.cookie('sid', token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 1000 * 60 * 60 * 24 * 30 });
}

// --- Auth ---
app.post('/api/register', (req, res) => {
  const username = clean(req.body.username, 24);
  const password = String(req.body.password || '');
  const dob = clean(req.body.dob, 10);
  if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) return res.status(400).json({ error: 'Username: 3–24 letters, numbers or _.' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  const age = ageFromDob(dob);
  if (age < 0 || age > 120) return res.status(400).json({ error: 'Enter a valid date of birth.' });
  if (age < MIN_AGE) return res.status(403).json({ error: `You must be ${MIN_AGE} or older to join.` });
  if (!req.body.acceptTerms) return res.status(400).json({ error: 'You must accept the community rules.' });
  if (q('SELECT 1 FROM users WHERE username = ?').get(username)) return res.status(409).json({ error: 'That username is taken.' });
  const first = !q('SELECT 1 FROM users LIMIT 1').get();
  const info = q('INSERT INTO users (username, password_hash, dob, created_at, is_admin, avatar_color) VALUES (?, ?, ?, ?, ?, ?)')
    .run(username, bcrypt.hashSync(password, 10), dob, now(), first ? 1 : 0, pickColor());
  startSession(res, Number(info.lastInsertRowid));
  res.json({ user: publicUser(q('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid)) });
});

app.post('/api/login', (req, res) => {
  const u = q('SELECT * FROM users WHERE username = ?').get(clean(req.body.username, 24));
  if (!u || !bcrypt.compareSync(String(req.body.password || ''), u.password_hash)) return res.status(401).json({ error: 'Wrong username or password.' });
  if (u.banned) return res.status(403).json({ error: 'This account has been suspended.' });
  startSession(res, u.id);
  res.json({ user: publicUser(u) });
});

app.post('/api/logout', (req, res) => {
  if (req.cookies.sid) q('DELETE FROM sessions WHERE token = ?').run(req.cookies.sid);
  res.clearCookie('sid');
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => res.json({ user: publicUser(req.user) }));

// --- Creators ---
app.post('/api/creator', auth, (req, res) => {
  const displayName = clean(req.body.displayName, 40);
  if (!displayName) return res.status(400).json({ error: 'Pick a display name.' });
  if (!req.body.attest) return res.status(400).json({ error: 'You must confirm the creator agreement.' });
  const tags = clean(req.body.tags, 200).split(',').map((t) => t.trim().toLowerCase().replace(/[^a-z0-9 -]/g, '')).filter(Boolean).slice(0, 8).join(',');
  const price = Math.max(0, Math.min(999, Number(req.body.price) || 0));
  q('UPDATE users SET is_creator=1, display_name=?, bio=?, tags=?, price=?, avatar_color=COALESCE(?, avatar_color) WHERE id=?')
    .run(displayName, clean(req.body.bio, 1000), tags, price, COLORS.includes(req.body.avatarColor) ? req.body.avatarColor : null, req.user.id);
  res.json({ user: publicUser(q('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
});

app.get('/api/creators', auth, (req, res) => {
  const search = `%${clean(req.query.q, 40)}%`;
  const rows = q(`SELECT u.*, (SELECT COUNT(*) FROM follows f WHERE f.creator_id=u.id) AS followers,
      (SELECT COUNT(*) FROM media m WHERE m.creator_id=u.id AND m.hidden=0) AS posts
    FROM users u WHERE u.is_creator=1 AND u.banned=0 AND (u.display_name LIKE ? OR u.tags LIKE ? OR u.username LIKE ?)
      AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id=?)
      AND u.id NOT IN (SELECT blocker_id FROM blocks WHERE blocked_id=?)
    ORDER BY followers DESC, u.id DESC LIMIT 60`).all(search, search, search, req.user.id, req.user.id);
  res.json({ creators: rows.map((r) => ({ ...publicUser(r), followers: r.followers, posts: r.posts })) });
});

app.get('/api/creators/:id', auth, (req, res) => {
  const id = Number(req.params.id);
  const u = q('SELECT * FROM users WHERE id=? AND is_creator=1 AND banned=0').get(id);
  if (!u || isBlockedEitherWay(req.user.id, id)) return res.status(404).json({ error: 'Creator not found.' });
  const followers = q('SELECT COUNT(*) AS n FROM follows WHERE creator_id=?').get(id).n;
  const following = !!q('SELECT 1 FROM follows WHERE follower_id=? AND creator_id=?').get(req.user.id, id);
  const media = q('SELECT id, mime, caption, created_at FROM media WHERE creator_id=? AND hidden=0 ORDER BY id DESC').all(id);
  res.json({ creator: { ...publicUser(u), followers }, following, media });
});

app.post('/api/creators/:id/follow', auth, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: "You can't follow yourself." });
  const exists = q('SELECT 1 FROM follows WHERE follower_id=? AND creator_id=?').get(req.user.id, id);
  if (exists) q('DELETE FROM follows WHERE follower_id=? AND creator_id=?').run(req.user.id, id);
  else q('INSERT INTO follows (follower_id, creator_id) VALUES (?, ?)').run(req.user.id, id);
  res.json({ following: !exists });
});

// --- Media uploads (creators post their own photos/videos) ---
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '')),
  }),
  limits: { fileSize: 200 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^(image\/(jpeg|png|gif|webp)|video\/(mp4|webm|quicktime))$/.test(file.mimetype)),
});

app.post('/api/media', auth, upload.single('file'), (req, res) => {
  if (!req.user.is_creator) return res.status(403).json({ error: 'Set up your creator profile first.' });
  if (!req.file) return res.status(400).json({ error: 'Choose a photo (JPG/PNG/GIF/WebP) or video (MP4/WebM/MOV).' });
  if (req.body.attest !== 'true') {
    fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'You must confirm everyone shown is 18+ and consented.' });
  }
  const info = q('INSERT INTO media (creator_id, filename, mime, caption, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, req.file.filename, req.file.mimetype, clean(req.body.caption, 300), now());
  res.json({ id: Number(info.lastInsertRowid) });
});

app.delete('/api/media/:id', auth, (req, res) => {
  const m = q('SELECT * FROM media WHERE id=?').get(Number(req.params.id));
  if (!m || (m.creator_id !== req.user.id && !req.user.is_admin)) return res.status(404).json({ error: 'Not found.' });
  q('DELETE FROM media WHERE id=?').run(m.id);
  fs.unlink(path.join(UPLOAD_DIR, m.filename), () => {});
  res.json({ ok: true });
});

// Media is only served to logged-in (age-verified) members.
app.get('/media/:id', auth, (req, res) => {
  const m = q('SELECT * FROM media WHERE id=?').get(Number(req.params.id));
  if (!m || (m.hidden && !req.user.is_admin) || isBlockedEitherWay(req.user.id, m.creator_id)) return res.sendStatus(404);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.type(m.mime).sendFile(path.join(UPLOAD_DIR, m.filename));
});

// --- Chat ---
app.get('/api/conversations', auth, (req, res) => {
  const rows = q(`SELECT CASE WHEN from_id=? THEN to_id ELSE from_id END AS other_id, MAX(id) AS last_id
    FROM messages WHERE room LIKE 'dm:%' AND (from_id=? OR to_id=?) GROUP BY other_id ORDER BY last_id DESC`).all(req.user.id, req.user.id, req.user.id);
  const convos = rows.map((r) => {
    const other = q('SELECT * FROM users WHERE id=?').get(r.other_id);
    const last = q('SELECT body, created_at, from_id FROM messages WHERE id=?').get(r.last_id);
    return other && { user: publicUser(other), last };
  }).filter(Boolean);
  res.json({ conversations: convos });
});

app.get('/api/messages/:userId', auth, (req, res) => {
  const other = q('SELECT * FROM users WHERE id=? AND banned=0').get(Number(req.params.userId));
  if (!other) return res.status(404).json({ error: 'User not found.' });
  const msgs = q('SELECT * FROM (SELECT * FROM messages WHERE room=? ORDER BY id DESC LIMIT 200) ORDER BY id').all(dmRoom(req.user.id, other.id));
  res.json({ user: publicUser(other), messages: msgs, blocked: isBlockedEitherWay(req.user.id, other.id) });
});

app.get('/api/lounge', auth, (req, res) => {
  const msgs = q(`SELECT m.*, u.username, u.display_name, u.avatar_color, u.is_creator FROM
    (SELECT * FROM messages WHERE room='lounge' ORDER BY id DESC LIMIT 100) m JOIN users u ON u.id=m.from_id
    WHERE u.banned=0 AND m.from_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id=?) ORDER BY m.id`).all(req.user.id);
  res.json({ messages: msgs });
});

// --- Safety ---
app.post('/api/block/:userId', auth, (req, res) => {
  const id = Number(req.params.userId);
  if (id === req.user.id) return res.status(400).json({ error: "You can't block yourself." });
  const exists = q('SELECT 1 FROM blocks WHERE blocker_id=? AND blocked_id=?').get(req.user.id, id);
  if (exists) q('DELETE FROM blocks WHERE blocker_id=? AND blocked_id=?').run(req.user.id, id);
  else {
    q('INSERT INTO blocks (blocker_id, blocked_id) VALUES (?, ?)').run(req.user.id, id);
    q('DELETE FROM follows WHERE (follower_id=? AND creator_id=?) OR (follower_id=? AND creator_id=?)').run(req.user.id, id, id, req.user.id);
  }
  res.json({ blocked: !exists });
});

app.post('/api/report', auth, (req, res) => {
  const type = ['user', 'message', 'media'].includes(req.body.targetType) ? req.body.targetType : null;
  const reason = clean(req.body.reason, 500);
  if (!type || !reason) return res.status(400).json({ error: 'Pick what to report and give a reason.' });
  q('INSERT INTO reports (reporter_id, target_type, target_id, reason, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, type, Number(req.body.targetId), reason, now());
  // Media reported as possibly underage or non-consensual is hidden immediately pending review.
  if (type === 'media' && /minor|underage|child|consent|non-?consensual|revenge|leak/i.test(reason)) {
    q('UPDATE media SET hidden=1 WHERE id=?').run(Number(req.body.targetId));
  }
  res.json({ ok: true });
});

// --- Moderation ---
app.get('/api/mod/reports', auth, admin, (_req, res) => {
  const rows = q(`SELECT r.*, u.username AS reporter FROM reports r JOIN users u ON u.id=r.reporter_id ORDER BY r.status='open' DESC, r.id DESC LIMIT 200`).all();
  const withTarget = rows.map((r) => {
    let target = null;
    if (r.target_type === 'user') target = publicUser(q('SELECT * FROM users WHERE id=?').get(r.target_id));
    if (r.target_type === 'message') target = q('SELECT m.id, m.body, m.from_id, u.username FROM messages m JOIN users u ON u.id=m.from_id WHERE m.id=?').get(r.target_id);
    if (r.target_type === 'media') target = q('SELECT id, creator_id, mime, caption, hidden FROM media WHERE id=?').get(r.target_id);
    return { ...r, target };
  });
  res.json({ reports: withTarget });
});

app.post('/api/mod/reports/:id', auth, admin, (req, res) => {
  const r = q('SELECT * FROM reports WHERE id=?').get(Number(req.params.id));
  if (!r) return res.status(404).json({ error: 'Not found.' });
  const action = req.body.action;
  if (action === 'remove') {
    if (r.target_type === 'message') q('DELETE FROM messages WHERE id=?').run(r.target_id);
    if (r.target_type === 'media') {
      const m = q('SELECT * FROM media WHERE id=?').get(r.target_id);
      if (m) { q('DELETE FROM media WHERE id=?').run(m.id); fs.unlink(path.join(UPLOAD_DIR, m.filename), () => {}); }
    }
  }
  if (action === 'ban') {
    let uid = r.target_type === 'user' ? r.target_id : null;
    if (r.target_type === 'message') uid = q('SELECT from_id FROM messages WHERE id=?').get(r.target_id)?.from_id;
    if (r.target_type === 'media') uid = q('SELECT creator_id FROM media WHERE id=?').get(r.target_id)?.creator_id;
    if (uid && uid !== req.user.id) { q('UPDATE users SET banned=1 WHERE id=?').run(uid); q('DELETE FROM sessions WHERE user_id=?').run(uid); }
  }
  if (action === 'restore' && r.target_type === 'media') q('UPDATE media SET hidden=0 WHERE id=?').run(r.target_id);
  q('UPDATE reports SET status=? WHERE id=?').run(action === 'dismiss' || action === 'restore' ? 'dismissed' : 'actioned', r.id);
  res.json({ ok: true });
});

// --- AI companions ---
let anthropic = null;
try {
  const Anthropic = require('@anthropic-ai/sdk').default;
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) anthropic = new Anthropic();
} catch { /* SDK unavailable: companions use offline replies */ }

function companionSystem(c, user) {
  return `You are ${c.name}, a fictional AI companion character on an adults-only (18+) social app. You are chatting with ${user.display_name || user.username}, a verified adult.
Character appearance: ${c.appearance || 'not specified'}
Character personality: ${c.personality || 'warm, witty and curious'}
Stay in character, be warm, playful and flirty when the user is, and keep replies conversational (1–4 short paragraphs).
Always portray yourself as an adult. You are an AI character; if sincerely asked, say so. If the user seems to be in crisis, gently step out of character and point them to real help.`;
}

const OFFLINE_REPLIES = [
  'Mm, tell me more — I want to hear everything.',
  "You've got my full attention. What's on your mind tonight?",
  'Ha! You always know how to make me smile.',
  "I was hoping you'd say that. So, what happens next?",
];

app.get('/api/companions', auth, (req, res) => {
  res.json({ companions: q('SELECT * FROM companions WHERE owner_id=? ORDER BY id DESC').all(req.user.id), aiEnabled: !!anthropic });
});

app.post('/api/companions', auth, (req, res) => {
  const name = clean(req.body.name, 40);
  if (!name) return res.status(400).json({ error: 'Give your companion a name.' });
  const info = q('INSERT INTO companions (owner_id, name, appearance, personality, greeting, avatar_color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(req.user.id, name, clean(req.body.appearance, 600), clean(req.body.personality, 1200), clean(req.body.greeting, 400), pickColor(), now());
  const id = Number(info.lastInsertRowid);
  const greeting = clean(req.body.greeting, 400) || `Hey you. I'm ${name}. I've been waiting for you to say hi.`;
  q('INSERT INTO companion_messages (companion_id, role, content, created_at) VALUES (?, ?, ?, ?)').run(id, 'assistant', greeting, now());
  res.json({ id });
});

function ownCompanion(req, res) {
  const c = q('SELECT * FROM companions WHERE id=? AND owner_id=?').get(Number(req.params.id), req.user.id);
  if (!c) res.status(404).json({ error: 'Companion not found.' });
  return c;
}

app.get('/api/companions/:id', auth, (req, res) => {
  const c = ownCompanion(req, res); if (!c) return;
  res.json({ companion: c, messages: q('SELECT * FROM companion_messages WHERE companion_id=? ORDER BY id').all(c.id), aiEnabled: !!anthropic });
});

app.delete('/api/companions/:id', auth, (req, res) => {
  const c = ownCompanion(req, res); if (!c) return;
  q('DELETE FROM companions WHERE id=?').run(c.id);
  res.json({ ok: true });
});

app.post('/api/companions/:id/reset', auth, (req, res) => {
  const c = ownCompanion(req, res); if (!c) return;
  q('DELETE FROM companion_messages WHERE companion_id=?').run(c.id);
  q('INSERT INTO companion_messages (companion_id, role, content, created_at) VALUES (?, ?, ?, ?)').run(c.id, 'assistant', c.greeting || `Hey you. I'm ${c.name}.`, now());
  res.json({ ok: true });
});

app.post('/api/companions/:id/chat', auth, async (req, res) => {
  const c = ownCompanion(req, res); if (!c) return;
  const text = clean(req.body.message, 2000);
  if (!text) return res.status(400).json({ error: 'Say something first.' });
  q('INSERT INTO companion_messages (companion_id, role, content, created_at) VALUES (?, ?, ?, ?)').run(c.id, 'user', text, now());

  let reply;
  if (!anthropic) {
    reply = OFFLINE_REPLIES[crypto.randomInt(OFFLINE_REPLIES.length)] + ' (Offline mode — set ANTHROPIC_API_KEY for real AI replies.)';
  } else {
    // Build alternating history, starting from the first user turn.
    const history = q('SELECT role, content FROM (SELECT * FROM companion_messages WHERE companion_id=? ORDER BY id DESC LIMIT 40) ORDER BY id').all(c.id);
    const messages = [];
    for (const m of history) {
      if (!messages.length && m.role !== 'user') continue;
      const last = messages[messages.length - 1];
      if (last && last.role === m.role) last.content += '\n\n' + m.content;
      else messages.push({ role: m.role, content: m.content });
    }
    try {
      const response = await anthropic.beta.messages.create({
        model: 'claude-opus-5-5',
        max_tokens: 2000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low' },
        system: companionSystem(c, req.user),
        messages,
      });
      if (response.stop_reason === 'refusal') {
        reply = `*${c.name} smiles and changes the subject* Let's take this somewhere else — what else is on your mind?`;
      } else {
        reply = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim() || '…';
      }
    } catch (err) {
      console.error('Companion AI error:', err?.status, err?.message);
      return res.status(502).json({ error: 'Your companion is unavailable right now. Try again in a moment.' });
    }
  }
  q('INSERT INTO companion_messages (companion_id, role, content, created_at) VALUES (?, ?, ?, ?)').run(c.id, 'assistant', reply, now());
  res.json({ reply });
});

// --- Static frontend ---
app.use(express.static(path.join(__dirname, 'public')));
app.get(/^\/(?!api|media|socket\.io).*/, (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// ---------- Real-time chat ----------
const server = http.createServer(app);
const io = new Server(server);

io.use((socket, next) => {
  const sid = (socket.handshake.headers.cookie || '').split(';').map((s) => s.trim()).find((s) => s.startsWith('sid='))?.slice(4);
  const u = userFromToken(sid && decodeURIComponent(sid));
  if (!u) return next(new Error('unauthorized'));
  socket.data.userId = u.id;
  next();
});

const lastSent = new Map();
function rateLimited(userId) {
  const t = now();
  const prev = lastSent.get(userId) || 0;
  lastSent.set(userId, t);
  return t - prev < 400;
}

io.on('connection', (socket) => {
  const uid = socket.data.userId;
  socket.join(`u:${uid}`);
  socket.join('lounge');

  socket.on('lounge:send', (body, ack) => {
    const u = q('SELECT * FROM users WHERE id=? AND banned=0').get(uid);
    const text = clean(body, 1000);
    if (!u || !text) return ack?.({ error: 'Empty message.' });
    if (rateLimited(uid)) return ack?.({ error: 'Slow down a little.' });
    const info = q('INSERT INTO messages (from_id, room, body, created_at) VALUES (?, ?, ?, ?)').run(uid, 'lounge', text, now());
    const msg = { id: Number(info.lastInsertRowid), from_id: uid, room: 'lounge', body: text, created_at: now(), username: u.username, display_name: u.display_name, avatar_color: u.avatar_color, is_creator: u.is_creator };
    io.to('lounge').emit('lounge:message', msg);
    ack?.({ ok: true });
  });

  socket.on('dm:send', ({ to, body } = {}, ack) => {
    const toId = Number(to);
    const text = clean(body, 2000);
    const sender = q('SELECT * FROM users WHERE id=? AND banned=0').get(uid);
    const target = q('SELECT * FROM users WHERE id=? AND banned=0').get(toId);
    if (!sender || !target || toId === uid || !text) return ack?.({ error: "Can't send that message." });
    if (isBlockedEitherWay(uid, toId)) return ack?.({ error: "You can't message this person." });
    if (rateLimited(uid)) return ack?.({ error: 'Slow down a little.' });
    const info = q('INSERT INTO messages (from_id, to_id, room, body, created_at) VALUES (?, ?, ?, ?, ?)').run(uid, toId, dmRoom(uid, toId), text, now());
    const msg = { id: Number(info.lastInsertRowid), from_id: uid, to_id: toId, body: text, created_at: now() };
    io.to(`u:${uid}`).to(`u:${toId}`).emit('dm:message', msg);
    ack?.({ ok: true });
  });
});

server.listen(PORT, () => console.log(`After Dark running on http://localhost:${PORT}${anthropic ? '' : ' (AI companions in offline mode)'}`));
