const path = require('path');
const readline = require('readline');
const bcrypt = require('bcrypt');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const { createPool } = require('../config/db');

function askQuestion(rl, question) {
  return new Promise((resolve) => {
    rl.question(question, (answer) => resolve(answer));
  });
}

function askHiddenPassword(promptText) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      rl.question(promptText, (answer) => {
        rl.close();
        resolve(answer);
      });
      return;
    }

    process.stdout.write(promptText);
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let password = '';

    function cleanup() {
      stdin.removeListener('data', onData);
      if (stdin.isTTY) {
        stdin.setRawMode(Boolean(wasRaw));
      }
      stdin.pause();
    }

    function onData(char) {
      if (char === '\r' || char === '\n' || char === '\u0004') {
        process.stdout.write('\n');
        cleanup();
        resolve(password);
      } else if (char === '\u0003') {
        process.stdout.write('\n');
        cleanup();
        reject(new Error('Prompt cancelled by user.'));
      } else if (char === '\u007f' || char === '\b') {
        if (password.length > 0) {
          password = password.slice(0, -1);
          process.stdout.write('\b \b');
        }
      } else {
        password += char;
        process.stdout.write('*');
      }
    }

    stdin.on('data', onData);
  });
}

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let pool;

  try {
    console.log('=== Create Initial Administrator Account ===');
    const rawUsername = await askQuestion(rl, 'Enter admin username (3-64 chars): ');
    const username = rawUsername.trim();
    rl.close();

    if (!/^[a-zA-Z0-9_.-]{3,64}$/.test(username)) {
      console.error(
        'Error: Username must be 3-64 characters and contain only letters, numbers, ., _, or -.'
      );
      process.exitCode = 1;
      return;
    }

    const password = await askHiddenPassword('Enter admin password (min 8 chars): ');
    if (password.length < 8 || password.length > 128) {
      console.error('Error: Password must be between 8 and 128 characters.');
      process.exitCode = 1;
      return;
    }

    const confirmPassword = await askHiddenPassword('Confirm admin password: ');
    if (password !== confirmPassword) {
      console.error('Error: Passwords do not match.');
      process.exitCode = 1;
      return;
    }

    pool = createPool();

    const [existing] = await pool.query('SELECT id FROM admins WHERE username = ? LIMIT 1', [
      username
    ]);
    if (existing.length > 0) {
      console.error(`Error: Administrator "${username}" already exists.`);
      process.exitCode = 1;
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await pool.query('INSERT INTO admins (username, password_hash) VALUES (?, ?)', [
      username,
      passwordHash
    ]);

    console.log(`Administrator "${username}" created successfully.`);
  } catch (err) {
    console.error('Failed to create administrator:', err.message);
    process.exitCode = 1;
  } finally {
    try {
      rl.close();
    } catch {
      // ignore
    }
    if (pool) {
      await pool.end();
    }
  }
}

main();
