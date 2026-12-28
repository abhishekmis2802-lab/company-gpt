import bcrypt from 'bcryptjs';
import { pool } from '../config/db.js';

// Development seed: departments + one user per role. Change passwords before any real use.
const password = process.env.SEED_PASSWORD || 'ChangeMe123!';
const adminEmail = process.env.SEED_ADMIN_EMAIL || 'admin@example.com';
const hash = await bcrypt.hash(password, 12);

for (const d of ['HR', 'Finance', 'Engineering', 'Support']) {
  await pool.query('INSERT INTO departments(name) VALUES ($1) ON CONFLICT DO NOTHING', [d]);
}
const dep = async (n) => (await pool.query('SELECT id FROM departments WHERE name=$1', [n])).rows[0].id;
const role = async (n) => (await pool.query('SELECT id FROM roles WHERE name=$1', [n])).rows[0].id;

const users = [
  ['Admin', adminEmail, 'admin', null],
  ['Hannah HR', 'hr@example.com', 'hr', await dep('HR')],
  ['Mark Manager', 'manager@example.com', 'manager', await dep('Engineering')],
  ['Eve Employee', 'employee@example.com', 'employee', await dep('Engineering')],
  ['Carl Customer', 'customer@example.com', 'customer', null],
];
for (const [name, email, r, d] of users) {
  await pool.query(
    'INSERT INTO users(name,email,password_hash,role_id,department_id) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (email) DO NOTHING',
    [name, email, hash, await role(r), d],
  );
}
console.log(`Seeded. Login with any seeded email (e.g. ${adminEmail}) and password: ${password}`);
await pool.end();
