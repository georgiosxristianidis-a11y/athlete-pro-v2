// Копирует рантайм @rive-app/canvas в assets/panda-rive/, чтобы панда грузилась
// с того же origin (по умолчанию Rive идёт за wasm на unpkg/jsdelivr).
// Версия в имени файла: ETag в /assets считается по mtime и размеру, а новая
// версия обязана менять URL. После бампа: удалить файлы старой версии и поправить
// RUNTIME_VERSION в js/shared/panda-rive.js (сверяет test/panda-rive.test.js).
//   npm run vendor:rive
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = path.join(ROOT, 'node_modules/@rive-app/canvas');
const outDir = path.join(ROOT, 'assets/panda-rive');
const { version, license } = JSON.parse(readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));

mkdirSync(outDir, { recursive: true });
const banner = `/* Vendored from @rive-app/canvas@${version} (${license}). Regenerate with \`npm run vendor:rive\` - do not hand-edit. */\n`;
const js = readFileSync(path.join(pkgDir, 'rive.js'), 'utf8').replace(/^\/\/# sourceMappingURL=.*$/m, '').trimEnd();
writeFileSync(path.join(outDir, `rive-${version}.js`), `${banner}${js}\n`);
copyFileSync(path.join(pkgDir, 'rive.wasm'), path.join(outDir, `rive-${version}.wasm`));
copyFileSync(path.join(pkgDir, 'rive_fallback.wasm'), path.join(outDir, `rive_fallback-${version}.wasm`));
console.log(`[vendor-rive] @rive-app/canvas@${version} -> assets/panda-rive/`);
