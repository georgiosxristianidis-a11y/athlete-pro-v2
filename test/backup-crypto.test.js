import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lockBackup, unlockBackup, isLockedBackup } from '../js/shared/backup-crypto.js';

const JSON_IN = JSON.stringify({
  version: 1,
  workouts: [{ type: 'push', note: 'жим лёжа · πάγκος' }],
  pad: 'x'.repeat(100_000),
});
const PASSWORD = 'пароль-12345';

test('копия с паролем: зашифровал и расшифровал - данные те же, открытого текста в файле нет', async () => {
  const file = await lockBackup(JSON_IN, PASSWORD);
  assert.equal(isLockedBackup(file), true);
  assert.equal(file.includes('workouts'), false);
  assert.equal(await unlockBackup(file, PASSWORD), JSON_IN);
});

test('копия с паролем: неверный пароль и порча файла отклонены', async () => {
  const file = await lockBackup(JSON_IN, PASSWORD);
  await assert.rejects(unlockBackup(file, PASSWORD + '!'), /Wrong password or damaged file/);

  const env = JSON.parse(file);
  const flipped = (env.data[0] === 'A' ? 'B' : 'A') + env.data.slice(1);
  await assert.rejects(
    unlockBackup(JSON.stringify({ ...env, data: flipped }), PASSWORD),
    /Wrong password or damaged file/
  );
  await assert.rejects(
    unlockBackup(JSON.stringify({ ...env, kdf: { ...env.kdf, iterations: 1e9 } }), PASSWORD),
    /Unsupported/
  );
});

test('копия с паролем: короткий пароль не принимается, обычный бэкап не считается зашифрованным', async () => {
  await assert.rejects(lockBackup(JSON_IN, '1234567'), /too short/);
  assert.equal(isLockedBackup(JSON_IN), false);
  assert.equal(isLockedBackup('не json'), false);
});
