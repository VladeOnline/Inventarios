require('dotenv').config();
const readline = require('node:readline/promises');
const db = require('../src/db');
const { hashPassword } = require('../src/auth');
async function main() {
  if (await db.user.count()) throw new Error('Ya existen usuarios. Este comando solo crea el primer administrador.');
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const name = process.env.ADMIN_NAME?.trim();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !name || !password || password.length < 12) throw new Error('Defina ADMIN_EMAIL, ADMIN_NAME y ADMIN_PASSWORD (minimo 12 caracteres) en el entorno.');
  await db.user.create({ data: { email, name, passwordHash: await hashPassword(password), role: 'ADMIN' } });
  console.log('Administrador inicial creado. Elimine ADMIN_PASSWORD del entorno.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.$disconnect());
