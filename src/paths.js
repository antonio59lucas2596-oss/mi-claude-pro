const { app } = require('electron');
const path = require('path');
const fs = require('fs');

const DATA = path.join(app.getPath('appData'), 'Mi Claude PRO');
const PROJECT = path.join(DATA, 'Mi Proyecto Mi Claude PRO');
const MODELS = path.join(DATA, 'models');
const BACKUPS = path.join(DATA, 'backups');

for (const d of [DATA, PROJECT, MODELS, BACKUPS]) {
  try { fs.mkdirSync(d, { recursive: true }); }
  catch (e) { console.error('No se pudo crear la carpeta / Could not create folder:', d, e.message); }
}

module.exports = { DATA, PROJECT, MODELS, BACKUPS };