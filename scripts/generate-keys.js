// Genera el par de claves de firma (Ed25519). Se ejecuta UNA vez: npm run keys
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
fs.writeFileSync(path.join(__dirname, '..', 'src', 'update-pubkey.pem'), publicKey.export({ type: 'spki', format: 'pem' }));
fs.writeFileSync(path.join(__dirname, '..', 'private-key.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }));
console.log('Listo.\n1) src/update-pubkey.pem (clave PÚBLICA) se sube al repositorio.\n2) Copia TODO el contenido de private-key.pem al secreto UPDATE_PRIVATE_KEY de GitHub.\n3) Después BORRA private-key.pem de tu PC y no lo compartas con nadie.');
