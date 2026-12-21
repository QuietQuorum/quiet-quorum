// The council file's key, from the COUNCIL_CODE secret and a salt kept next to it on the "data" branch.
// From 19 to 21 December 2026 the council was public and council.json carried that key for anyone to read.
// The first pass that still finds council.json therefore takes a new salt (so a new key) and deletes the file.
// The old salt is kept: the films made before are sealed with the old key.
import fs from 'node:fs';
import path from 'node:path';
import { deriveKey, newSalt } from './vault.js';

const lines = file => fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\s+/).filter(Boolean) : [];

/** { salt, key, old: { salt: key } } for this pass, or null without a council code (at least 12 characters). */
export function councilKeys(vaultDir, code) {
  const saltFile = path.join(vaultDir, 'council-salt.txt'), oldFile = path.join(vaultDir, 'council-old-salts.txt'), publicFile = path.join(vaultDir, 'council.json');
  let [salt] = lines(saltFile);
  const old = lines(oldFile), leaked = fs.existsSync(publicFile);
  if (leaked && salt) { old.push(salt); fs.writeFileSync(oldFile, old.join('\n') + '\n'); salt = undefined; }
  if (!salt && code.length >= 12) { salt = newSalt(); fs.writeFileSync(saltFile, salt); }
  if (leaked) fs.rmSync(publicFile);
  return code.length < 12 ? null : { salt, key: deriveKey(code, salt), old: Object.fromEntries(old.map(s => [s, deriveKey(code, s)])) };
}
