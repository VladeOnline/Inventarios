const crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await scrypt(password, salt, 64);
  return `scrypt:${salt}:${hash.toString('hex')}`;
}
async function verifyPassword(password, stored) {
  const [algorithm, salt, hex] = (stored || '').split(':');
  if (algorithm !== 'scrypt' || !salt || !/^[a-f0-9]{128}$/.test(hex || '')) return false;
  const actual = await scrypt(password, salt, 64);
  return crypto.timingSafeEqual(actual, Buffer.from(hex, 'hex'));
}
function secret() {
  const value = process.env.JWT_SECRET;
  if (!value || value.length < 32) throw new Error('JWT_SECRET debe contener al menos 32 caracteres.');
  return value;
}
function signToken(user) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const pwd = crypto.createHash('sha256').update(user.passwordHash || '').digest('hex');
  const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: String(user.id), pwd, exp: Math.floor(Date.now() / 1000) + 8 * 3600 })}`;
  return `${token}.${crypto.createHmac('sha256', secret()).update(token).digest('base64url')}`;
}
function verifyToken(token) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Token invalido');
  const signature = crypto.createHmac('sha256', secret()).update(`${parts[0]}.${parts[1]}`).digest();
  const supplied = Buffer.from(parts[2], 'base64url');
  if (signature.length !== supplied.length || !crypto.timingSafeEqual(signature, supplied)) throw new Error('Token invalido');
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
  if (header.alg !== 'HS256' || !/^\d+$/.test(payload.sub) || !Number.isFinite(payload.exp) || payload.exp <= Date.now() / 1000) throw new Error('Token invalido');
  return Number(payload.sub);
}
function tokenMatchesPassword(token, user) {
  const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
  const current = crypto.createHash('sha256').update(user.passwordHash).digest('hex');
  return typeof payload.pwd === 'string' && payload.pwd === current;
}
module.exports = { hashPassword, verifyPassword, signToken, verifyToken, tokenMatchesPassword };
