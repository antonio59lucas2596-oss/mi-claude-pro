// Genera el par de claves de firma (Ed25519). Se ejecuta UNA vez: npm run keys
// Generates the Ed25519 signing key pair. Run ONCE: npm run keys
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const pubPath = path.join(__dirname, '..', 'src', 'update-pubkey.pem');
const privPath = path.join(os.homedir(), 'mi-claude-pro-private-key.pem');
const force = process.argv.includes('--force');

if (!force && (fs.existsSync(pubPath) && fs.readFileSync(pubPath, 'utf8').includes('BEGIN PUBLIC KEY') || fs.existsSync(privPath))) {
  console.error('Ya existe un par de claves. No se ha cambiado nada.\n' +
    'Si lo cambias, las apps ya instaladas rechazarán las actualizaciones nuevas.\n' +
    'Para crear uno nuevo a propósito: npm run keys -- --force\n\n' +
    'A key pair already exists. Nothing was changed. Use --force only on purpose.');
  process.exit(1);
}

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
fs.writeFileSync(pubPath, publicKey.export({ type: 'spki', format: 'pem' }));
fs.writeFileSync(privPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });

console.log(
  'Listo / Done.\n' +
  '1) src/update-pubkey.pem (clave PÚBLICA / PUBLIC key) se sube al repositorio.\n' +
  '2) Copia TODO el contenido de / Copy ALL the content of:\n   ' + privPath + '\n   al secreto UPDATE_PRIVATE_KEY de GitHub.\n' +
  '3) Después BORRA ese archivo y no lo compartas con nadie. / Then DELETE that file and never share it.'
);