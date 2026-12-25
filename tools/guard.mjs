import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const PATTERNS = {
  'private key': /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  'provider key': /\b(?:sk|pk|rk|psk|rzp)_(?:live|test)?_?[A-Za-z0-9]{12,}|\bsk-[A-Za-z0-9_-]{20,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[0-9A-Za-z_-]{30,}|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{30,}|\bnpm_[A-Za-z0-9]{30,}|\bEAA[A-Za-z0-9]{40,}|\bya29\.[\w-]{20,}/,
  'signed token': /\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{8,}/,
  'secret given a value': /(?:secret|password|passwd|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret)["']?\s*[:=]\s*["'][^"'\s$<{]{12,}["']/i,
  'address with a password': /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@"'`]+:[^\s/@"'`]+@/i,
  'email address': /\b[A-Za-z0-9._%+-]+@(?!example\.|users\.noreply\.github\.com|noreply\.|anthropic\.com)[A-Za-z0-9-]+\.(?:com|in|net|org|io|co|dev)\b/,
  'phone number': /\+91[\s-]?\d{5}[\s-]?\d{5}/,
  'path on a computer': /\b[A-Za-z]:[\\/](?:Users|code)[\\/]|\/(?:home|Users)\/[a-z][\w-]+\//,
};
const FORBIDDEN = /(?:^|\/)(?:\.env(?!\.example$)[^/]*|[^/]*\.(?:pem|key|p12|pfx|sqlite|db|log)|credentials[^/]*\.json|id_rsa[^/]*)$/i;
// --public is for a build server, which cannot hold the private word list: only the
// general patterns above are checked there. The hooks never use it, so nothing is
// committed or pushed from a computer without the full check.
const open = process.argv.includes('--public');
const NOT_USED = 'The private word list was not used: only the general patterns were checked.';
const list = join(git('rev-parse', '--absolute-git-dir').trim(), 'guard-private.txt');
if (!open && !existsSync(list)) {
  console.error('Stopped: the private word list is missing from the git folder, so nothing can be checked against it.');
  process.exit(1);
}
const words = open ? [] : readFileSync(list, 'utf8').split(/\r?\n/).map((word) => word.trim().toLowerCase()).filter(Boolean);
const found = [];

/** `first` is the number of the first line: 0 where a file's own name was put in front of its text. */
function look(where, text, first = 1) {
  for (const [index, line] of text.split('\n').entries()) {
    const at = index + first === 0 ? `${where} its name:` : `${where}:${index + first}`;
    for (const [name, pattern] of Object.entries(PATTERNS)) if (pattern.test(line)) found.push(`${at} ${name}`);
    const low = line.toLowerCase();
    if (words.some((word) => low.includes(word))) found.push(`${at} private name`);
  }
}

const revisions = process.argv.includes('--all') ? git('rev-list', '--all').split('\n').filter(Boolean) : [];
const seen = new Set();
function lookAtTree(label, rows) {
  for (const row of rows) {
    const [meta, path] = row.split('\t');
    const id = meta.split(' ')[label === 'staged' ? 1 : 2];
    if (FORBIDDEN.test(path)) found.push(`${label} ${path} a file of this kind never belongs here`);
    if (seen.has(id + path)) continue;
    seen.add(id + path);
    const text = git('cat-file', 'blob', id);
    if (path.startsWith('.githooks/') && text.includes('--public')) found.push(`${label} ${path} a hook runs the full guard, never --public`);
    look(`${label} ${path}`, `${path}\n${text}`, 0);
  }
}
lookAtTree('staged', git('ls-files', '-s').split('\n').filter(Boolean));
for (const revision of revisions) {
  lookAtTree(revision.slice(0, 8), git('ls-tree', '-r', revision).split('\n').filter(Boolean));
  look(`${revision.slice(0, 8)} message`, git('show', '-s', '--format=%an%n%ae%n%cn%n%ce%n%B', revision));
}
// A build server commits nothing, and git knows no email there.
if (!open && !git('config', 'user.email').trim().endsWith('@users.noreply.github.com')) found.push('the commit email is a real address');
if (found.length > 0) {
  console.error(`Stopped. ${found.length} thing(s) must not become public:\n${[...new Set(found)].slice(0, 40).join('\n')}${open ? `\n${NOT_USED}` : ''}`);
  process.exit(1);
}
console.log(`Guard: clean. ${seen.size} files looked at, ${revisions.length} commits.${open ? ` ${NOT_USED}` : ''}`);
