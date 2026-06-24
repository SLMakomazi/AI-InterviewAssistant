const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const ALGORITHM = "aes-256-gcm";

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function loadOrCreateKey(userDataPath) {
  ensureDir(userDataPath);
  const keyPath = path.join(userDataPath, "interview-assistant.key");
  if (!fs.existsSync(keyPath)) {
    fs.writeFileSync(keyPath, crypto.randomBytes(32), { mode: 0o600 });
  }
  const key = fs.readFileSync(keyPath);
  if (key.length !== 32) {
    throw new Error("Invalid encryption key length.");
  }
  return key;
}

function encryptJson(key, value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const plaintext = Buffer.from(JSON.stringify(value), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64");
}

function decryptJson(key, payload) {
  const raw = Buffer.from(payload, "base64");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const encrypted = raw.subarray(28);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return JSON.parse(plaintext.toString("utf8"));
}

class EncryptedStore {
  constructor(userDataPath) {
    this.userDataPath = userDataPath;
    this.dataPath = path.join(userDataPath, "sessions.enc.json");
    this.key = loadOrCreateKey(userDataPath);
    this.state = { sessions: [] };
    this.load();
  }

  load() {
    if (!fs.existsSync(this.dataPath)) {
      return;
    }
    const raw = fs.readFileSync(this.dataPath, "utf8");
    if (!raw.trim()) {
      return;
    }
    this.state = decryptJson(this.key, raw);
  }

  save() {
    ensureDir(this.userDataPath);
    fs.writeFileSync(this.dataPath, encryptJson(this.key, this.state), { mode: 0o600 });
  }

  createSession(payload) {
    const now = new Date().toISOString();
    const session = {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      resumeText: payload.resumeText || "",
      jobText: payload.jobText || "",
      notes: payload.notes || [],
      transcript: [],
      screenshots: [],
      autoDelete: Boolean(payload.autoDelete)
    };
    this.state.sessions.unshift(session);
    this.save();
    return session;
  }

  getSession(id) {
    return this.state.sessions.find((session) => session.id === id) || null;
  }

  updateSession(id, patch) {
    const session = this.getSession(id);
    if (!session) {
      throw new Error("Session not found.");
    }
    Object.assign(session, patch, { updatedAt: new Date().toISOString() });
    this.save();
    return session;
  }

  appendTranscript(id, entry) {
    const session = this.getSession(id);
    if (!session) {
      throw new Error("Session not found.");
    }
    session.transcript.push({ id: crypto.randomUUID(), at: new Date().toISOString(), ...entry });
    session.updatedAt = new Date().toISOString();
    this.save();
    return session.transcript.at(-1);
  }

  appendScreenshot(id, entry) {
    const session = this.getSession(id);
    if (!session) {
      throw new Error("Session not found.");
    }
    session.screenshots.push({ id: crypto.randomUUID(), at: new Date().toISOString(), ...entry });
    session.updatedAt = new Date().toISOString();
    this.save();
    return session.screenshots.at(-1);
  }

  deleteSession(id) {
    const before = this.state.sessions.length;
    this.state.sessions = this.state.sessions.filter((session) => session.id !== id);
    this.save();
    return before !== this.state.sessions.length;
  }
}

module.exports = { EncryptedStore };
