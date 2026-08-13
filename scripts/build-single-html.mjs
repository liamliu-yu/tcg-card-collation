import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const templatePath = path.join(root, 'src', 'template.html');
const corePath = path.join(root, 'src', 'core.js');
const appPath = path.join(root, 'src', 'app.js');
const vendorPath = path.join(root, 'vendor', 'xlsx.full.min.js');
const outputPath = path.join(root, 'card-rate-tool.html');

const [template, xlsx, core, app] = await Promise.all([
  fs.readFile(templatePath, 'utf8'),
  fs.readFile(vendorPath, 'utf8'),
  fs.readFile(corePath, 'utf8'),
  fs.readFile(appPath, 'utf8'),
]);

const html = template
  .replace('__XLSX_LIBRARY__', () => xlsx)
  .replace('__CORE_SCRIPT__', () => core)
  .replace('__APP_SCRIPT__', () => app);

await fs.writeFile(outputPath, html, 'utf8');
console.log(outputPath);
