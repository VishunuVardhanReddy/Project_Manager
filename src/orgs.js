'use strict';

const crypto = require('crypto');
const db = require('./db');

// Avoid ambiguous characters (0/O, 1/I) so codes are easy to read aloud.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomChunk(len) {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

// Produces a unique, human-friendly join code like "ACME-7F3X".
function generateJoinCode(companyName) {
  const prefix = (companyName || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4) || 'ORG';
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = `${prefix}-${randomChunk(4)}`;
    if (!db.prepare('SELECT 1 FROM organizations WHERE join_code = ?').get(code)) {
      return code;
    }
  }
  // Extremely unlikely fallback.
  return `${prefix}-${randomChunk(8)}`;
}

const findByJoinCode = (code) =>
  db.prepare('SELECT * FROM organizations WHERE join_code = ?').get(String(code).trim().toUpperCase());

module.exports = { generateJoinCode, findByJoinCode };
