// Se ejecuta en GitHub Actions: firma el instalador y crea latest.json
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const version = require('../package.json').version;
const file = `Mi-Claude-PRO-Setup-${version}.exe`;
const full = path.join(__dirname, '..', 'dist', file);
const sha256 = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
if (!process.env.UPDATE_PRIVATE_KEY) throw new Error('Falta el secreto UPDATE_PRIVATE_KEY');
const signature = crypto.sign(null, Buffer.from(`${version}|${sha256}`), process.env.UPDATE_PRIVATE_KEY).toString('base64');
const notes = process.env.NOTES || 'Mejoras y correcciones.';
fs.writeFileSync(path.join(__dirname, '..', 'dist', 'latest.json'), JSON.stringify({ version, file, sha256, signature, notes }, null, 2));
console.log('Firmado', file, sha256);

// Lista de modelos: se publica firmada junto con la app
const modelsFile = path.join(__dirname, '..', 'src', 'models.json');
const bytes = fs.readFileSync(modelsFile);
fs.writeFileSync(path.join(__dirname, '..', 'dist', 'models.json'), bytes);
fs.writeFileSync(path.join(__dirname, '..', 'dist', 'models.json.sig'), crypto.sign(null, bytes, process.env.UPDATE_PRIVATE_KEY).toString('base64'));
console.log('Lista de modelos firmada');
