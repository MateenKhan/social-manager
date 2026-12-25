// The checks that have to hold before a version goes out. Run after a build:
//
//   pnpm build && pnpm check
//
// 1. Types, in every workspace package.
// 2. Coupling: which part of the source may import which.
// 3. File sizes: no source file grows past its limit, no built entry past its budget.
// 4. Package contents: what `pnpm pack` would publish, and nothing else.
// 5. Papers: the package carries the same README and licence as the
//    repository, and the changelog has an entry for the version.
//
// Each rule prints the files that break it. The exit code is 1 when any does.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import ts from 'typescript';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = join(root, 'packages', 'social-manager');
const src = join(pkg, 'src');
const dist = join(pkg, 'dist');
const problems = [];
const note = (line) => console.log(line);
const fail = (rule, line) => problems.push(`${rule}: ${line}`);
const slash = (path) => path.split('\\').join('/');
const run = (command, args, cwd) => spawnSync(command, args, { cwd, encoding: 'utf8', shell: true });

function filesUnder(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesUnder(join(folder, entry.name)) : [join(folder, entry.name)]));
}

// ---------------------------------------------------------------- 1. types
function types() {
  const result = run('pnpm', ['-r', 'typecheck'], root);
  if (result.status !== 0) fail('types', `${result.stdout}${result.stderr}`.trim().split('\n').filter((line) => line.includes('error')).slice(0, 20).join('\n') || 'the type check did not pass');
  else note('types: clean');
}

// ------------------------------------------------------------- 2. coupling
/** Every import of a source file: where it leads, and whether anything but types comes through it. */
function importsOf(file) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found = [];
  const add = (specifier, typeOnly, lazy) => {
    if (!specifier.startsWith('.')) return found.push({ to: specifier, outside: true, typeOnly, lazy });
    const base = resolve(dirname(file), specifier);
    const to = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')].find((path) => existsSync(path) && statSync(path).isFile());
    found.push({ to: to ?? base, outside: false, typeOnly, lazy });
  };
  const visit = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const typeOnly = ts.isImportDeclaration(node) ? node.importClause?.isTypeOnly === true : node.isTypeOnly === true;
      add(node.moduleSpecifier.text, typeOnly, false);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
      add(node.arguments[0].text, false, true);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function coupling() {
  const before = problems.length;
  const files = filesUnder(src).filter((file) => /\.tsx?$/.test(file));
  const graph = new Map(files.map((file) => [file, importsOf(file)]));
  const name = (file) => slash(relative(src, file));
  const part = (file) => name(file).split('/')[0];
  /** The parts, lowest first. A part may use what stands before it, never what stands after. */
  const RULES = [
    // The rules and arithmetic: no screen, no call, no state. Only the types of the client's data.
    { part: 'logic', may: (to, link) => part(to) === 'logic' || (name(to) === 'client/types.ts' && link.typeOnly), outside: [] },
    // The client: types and the plain HTTP form. It knows nothing of the screens.
    { part: 'client', may: (to) => part(to) === 'client', outside: [] },
    { part: 'files', may: (to) => ['files', 'logic', 'client'].includes(part(to)), outside: ['pdfjs-dist'] },
    // State: no React, no screen.
    { part: 'state', may: (to) => ['state', 'logic', 'files', 'strings.ts'].includes(part(to)) || name(to) === 'client/types.ts', outside: [] },
    // The screens reach a server only through the client they are handed.
    { part: 'ui', may: (to) => name(to) !== 'client/fetch-client.ts' && name(to) !== 'client.ts', outside: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'] },
  ];
  for (const [file, links] of graph) {
    const rule = RULES.find((entry) => entry.part === part(file));
    if (!rule) continue;
    for (const link of links) {
      if (link.to.endsWith('.css')) continue;
      if (link.outside ? !rule.outside.includes(link.to) && !link.typeOnly : !rule.may(link.to, link)) fail('coupling', `${name(file)} must not import ${link.outside ? link.to : name(link.to)}`);
    }
  }
  if (!graph.has(join(src, 'strings.ts'))) fail('coupling', 'src/strings.ts is missing');
  for (const link of graph.get(join(src, 'strings.ts')) ?? []) if (!link.typeOnly) fail('coupling', `strings.ts must not import ${link.outside ? link.to : name(link.to)}`);

  // What an entry pulls in at once: everything reached without a lazy import().
  const reach = (entry) => {
    const seen = new Set();
    const walk = (file) => {
      if (seen.has(file)) return;
      seen.add(file);
      for (const link of graph.get(file) ?? []) if (!link.outside && !link.typeOnly && !link.lazy) walk(link.to);
    };
    walk(join(src, entry));
    return [...seen].map(name);
  };
  const PAGES = ['ui/WeekBoard.tsx', 'ui/DayList.tsx', 'ui/PostCard.tsx', 'ui/DraftTray.tsx', 'ui/PostsTable.tsx', 'ui/Schedules.tsx', 'ui/AccountsView.tsx', 'ui/AccountPage.tsx', 'ui/Activity.tsx', 'ui/PostPane.tsx', 'ui/SocialManager.tsx'];
  const ENTRIES = [
    // A host that only wants the composer does not download the board with it.
    { entry: 'composer.ts', never: [...PAGES, 'client/fetch-client.ts'] },
    { entry: 'preview.ts', never: [...PAGES, 'ui/Composer.tsx', 'state/store.ts', 'client/fetch-client.ts'] },
    { entry: 'logic.ts', never: (file) => !file.startsWith('logic/') && file !== 'logic.ts' },
    { entry: 'client.ts', never: (file) => !file.startsWith('client/') && file !== 'client.ts' },
    // The manager fetches the composer and the preview when they are opened.
    { entry: 'index.ts', never: ['ui/Composer.tsx', 'ui/NetworkPreview.tsx', 'ui/open-composer.tsx'] },
  ];
  for (const { entry, never } of ENTRIES) {
    const reached = reach(entry);
    if (reached.length < 2) fail('coupling', `${entry} reaches nothing: the check is looking in the wrong place`);
    for (const file of reached) if (typeof never === 'function' ? never(file) : never.includes(file)) fail('coupling', `the entry ${entry} pulls in ${file}`);
  }
  for (const page of PAGES) if (!graph.has(join(src, page))) fail('coupling', `${page} is named in the check and does not exist`);
  if (problems.length === before) note(`coupling: clean (${files.length} files)`);
}

// ---------------------------------------------------------------- 3. sizes
const SOURCE_LINES = 800;
/** Compressed bytes an entry may weigh with every chunk it loads at once, our own code only. */
const BUDGETS = { 'index.js': 56_000, 'composer.js': 42_000, 'preview.js': 18_000, 'client.js': 5_000, 'logic.js': 14_000, 'social-manager.css': 12_000 };

function sizes() {
  const before = problems.length;
  for (const file of filesUnder(src)) {
    const lines = readFileSync(file, 'utf8').split('\n').length;
    if (lines > SOURCE_LINES) fail('sizes', `${slash(relative(root, file))} has ${lines} lines, over ${SOURCE_LINES}`);
  }
  if (!existsSync(dist)) return fail('sizes', 'there is no build to weigh: run pnpm build first');
  const weigh = (entry) => {
    const seen = new Set();
    const walk = (file) => {
      if (seen.has(file) || !existsSync(file)) return;
      seen.add(file);
      // Static imports only: `import x from './chunk.js'` and `export ... from`, never `import('./chunk.js')`.
      for (const match of readFileSync(file, 'utf8').matchAll(/(?:^|[;}\s])(?:import|export)\s*(?:[^'"()]*?\sfrom\s*)?["'](\.[^"']+)["']/g)) walk(resolve(dirname(file), match[1]));
    };
    walk(join(dist, entry));
    return [...seen].reduce((sum, file) => sum + gzipSync(readFileSync(file)).length, 0);
  };
  for (const [entry, budget] of Object.entries(BUDGETS)) {
    if (!existsSync(join(dist, entry))) {
      fail('sizes', `${entry} was not built`);
      continue;
    }
    const weight = weigh(entry);
    note(`sizes: ${entry.padEnd(20)} ${(weight / 1000).toFixed(1).padStart(5)} kB compressed, budget ${(budget / 1000).toFixed(0)} kB`);
    if (weight > budget) fail('sizes', `${entry} weighs ${weight} bytes compressed, over its budget of ${budget}`);
  }
  if (problems.length === before) note('sizes: clean');
}

// ------------------------------------------------------- 4. what is packed
function packed() {
  const before = problems.length;
  if (!existsSync(dist)) return fail('package', 'there is no build to pack: run pnpm build first');
  const folder = mkdtempSync(join(tmpdir(), 'social-manager-pack-'));
  try {
    const pack = run('pnpm', ['pack', '--pack-destination', `"${folder}"`], pkg);
    const tarball = readdirSync(folder).find((file) => file.endsWith('.tgz'));
    if (pack.status !== 0 || !tarball) return fail('package', `pnpm pack did not make a file: ${pack.stderr.trim()}`);
    const listed = run('tar', ['-tzf', tarball], folder);
    const files = listed.stdout.split('\n').map((line) => line.trim().replace(/^package\//, '')).filter(Boolean);
    if (listed.status !== 0 || files.length === 0) return fail('package', 'the packed file could not be read');
    const allowed = (file) => file === 'package.json' || file === 'README.md' || file === 'LICENSE' || file === 'CHANGELOG.md' || /^dist\/[\w./-]+\.(js|css|d\.ts)$/.test(file);
    for (const file of files) {
      if (!allowed(file)) fail('package', `${file} is in the package and has no business there`);
      if (/(^|\/)(test|tests|__tests__|demo|apps|src)\//.test(file) || /\.(test|spec)\./.test(file)) fail('package', `${file} is a test, demo or source file`);
      if (/\.map$/.test(file)) fail('package', `${file} is a source map`);
      if (/\.(webp|png|jpe?g|gif|webm|mp4|pdf)$/i.test(file)) fail('package', `${file} is a picture or film`);
    }
    for (const needed of ['package.json', 'README.md', 'LICENSE', 'CHANGELOG.md', 'dist/index.js', 'dist/composer.js', 'dist/preview.js', 'dist/client.js', 'dist/logic.js', 'dist/social-manager.css', 'dist/types/index.d.ts']) {
      if (!files.includes(needed)) fail('package', `${needed} is missing from the package`);
    }
    for (const file of files.filter((entry) => entry.startsWith('dist/') && entry.endsWith('.js'))) {
      const text = readFileSync(join(pkg, file), 'utf8');
      if (text.includes('sourceMappingURL') || text.includes('sourcesContent')) fail('package', `${file} carries a source map`);
      if (/\beval\s*\(|new Function\s*\(/.test(text)) fail('package', `${file} uses eval, which a strict content policy refuses`);
    }
    const manifest = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'));
    for (const script of ['preinstall', 'install', 'postinstall', 'prepare']) if (manifest.scripts?.[script]) fail('package', `package.json has a "${script}" script`);
    if (Object.keys(manifest.dependencies ?? {}).length > 0) fail('package', `package.json has runtime dependencies: ${Object.keys(manifest.dependencies).join(', ')}`);
    const weight = statSync(join(folder, tarball)).size;
    note(`package: ${files.length} files, ${(weight / 1000).toFixed(1)} kB packed`);
    if (problems.length === before) note('package: clean');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** npm shows the README of the package and GitHub the one at the root, so they are kept the same, with links that work from both. */
function papers() {
  const before = problems.length;
  const read = (...parts) => (existsSync(join(...parts)) ? readFileSync(join(...parts), 'utf8').replace(/\r\n/g, '\n') : null);
  for (const name of ['README.md', 'LICENSE']) {
    const here = read(root, name);
    const there = read(pkg, name);
    if (here === null || there === null) fail('papers', `${name} is missing at the root or in the package`);
    else if (here !== there) fail('papers', `${name} of the package differs from the one at the root: copy the root one over it`);
  }
  const readme = read(root, 'README.md') ?? '';
  for (const [, target] of readme.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (!/^(https:\/\/|#)/.test(target ?? '')) fail('papers', `README.md links to "${target}", which does not open from the npm page: use a full https address`);
  }
  const { version } = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'));
  const changes = read(pkg, 'CHANGELOG.md') ?? '';
  if (!changes.split('\n').includes(`## ${version}`)) fail('papers', `CHANGELOG.md has no "## ${version}" entry`);
  for (const name of ['CONTRIBUTING.md', 'SECURITY.md']) if (read(root, name) === null) fail('papers', `${name} is missing`);
  if (problems.length === before) note('papers: clean');
}

const only = process.argv[2];
const CHECKS = { types, coupling, sizes, package: packed, papers };
for (const [name, check] of Object.entries(CHECKS)) if (!only || only === name) check();
if (problems.length > 0) console.error(`\n${problems.length} to fix\n${problems.join('\n')}`);
process.exitCode = problems.length > 0 ? 1 : 0;
