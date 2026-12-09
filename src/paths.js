const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const DATA = path.join(app.getPath('appData'), 'Mi Claude PRO');
const PROJECT = path.join(DATA, 'Mi Proyecto Mi Claude PRO');
const MODELS = path.join(DATA, 'models');
const BACKUPS = path.join(DATA, 'backups');
for (const d of [DATA, PROJECT, MODELS, BACKUPS]) fs.mkdirSync(d, { recursive: true });
module.exports = { DATA, PROJECT, MODELS, BACKUPS };
