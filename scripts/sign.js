// Se ejecuta en GitHub Actions: firma el instalador y crea latest.json
// Runs in GitHub Actions: signs the installer and creates latest.json
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const version = require('../package.json').version;
const file = `Mi-Claude-PRO-Setup-${version}.exe`;
const full = path.join(dist, file);

function fail(msg) { console.error('ERROR: ' + msg); process.exit(1); }

if (!/^\d+\.\d+\.\d+$/.test(version)) fail('La versión de package.json no es válida / Invalid version in package.json: ' + version);

let privateKey = (process.env.UPDATE_PRIVATE_KEY || '').trim();
if (!privateKey) fail('Falta el secreto UPDATE_PRIVATE_KEY / Missing UPDATE_PRIVATE_KEY secret');
privateKey = privateKey.replace(/\\n/g, '\n');

let publicKey = '';
try { publicKey = fs.readFileSync(path.join(root, 'src', 'update-pubkey.pem'), 'utf8'); } catch { /* se avisa abajo */ }
if (!publicKey.includes('BEGIN PUBLIC KEY')) fail('Falta src/update-pubkey.pem o no es una clave pública / src/update-pubkey.pem is missing or not a public key');

if (!fs.existsSync(full)) fail('No se encontró el instalador / Installer not found: dist/' + file);

function sign(data) {
  try { return crypto.sign(null, data, privateKey); }
  catch { return fail('La clave privada del secreto no es válida (¿está completa, con BEGIN y END?) / The private key secret is invalid (is it complete, with BEGIN and END?)'); }
}

function mismatch() {
  return fail('La clave privada NO es la pareja de src/update-pubkey.pem. Las apps rechazarían esta actualización. / The private key does NOT match src/update-pubkey.pem. Installed apps would reject this update.');
}

function sha256File(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(p).on('data', (c) => h.update(c)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

(async () => {
  const sha256 = await sha256File(full);

  const signature = sign(Buffer.from(`${version}|${sha256}`));
  if (!crypto.verify(null, Buffer.from(`${version}|${sha256}`), publicKey, signature)) mismatch();

  const notes = process.env.NOTES || 'Mejoras y correcciones. / Improvements and fixes.';
  fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(path.join(dist, 'latest.json'), JSON.stringify({ version, file, sha256, signature: signature.toString('base64'), notes }, null, 2));
  console.log('Firmado / Signed', file, sha256);

  // Lista de modelos: se publica firmada junto con la app
  const bytes = fs.readFileSync(path.join(root, 'src', 'models.json'));
  try { JSON.parse(bytes.toString('utf8')); } catch { fail('src/models.json no es un JSON válido / src/models.json is not valid JSON'); }
  const modelsSig = sign(bytes);
  if (!crypto.verify(null, bytes, publicKey, modelsSig)) mismatch();
  fs.writeFileSync(path.join(dist, 'models.json'), bytes);
  fs.writeFileSync(path.join(dist, 'models.json.sig'), modelsSig.toString('base64'));
  console.log('Lista de modelos firmada / Model list signed');
})().catch((e) => fail(e.message));