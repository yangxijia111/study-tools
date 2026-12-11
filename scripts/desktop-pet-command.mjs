import { createRequire } from 'node:module';
import { inside, root } from './lib.mjs';
const require = createRequire(import.meta.url);
const { createDesktopPet } = require('../desktop/pet-desktop.cjs');
const pet = createDesktopPet({ appRoot: root, dataDir: inside(process.env.STUDY_PET_PARENT || '.study-tools-data') });
const action = process.argv[2] || 'status';
console.log(JSON.stringify(action === 'start' ? await pet.start() : action === 'stop' ? await pet.stop() : await pet.command(action), null, 2));
