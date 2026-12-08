#!/usr/bin/env node
// PreToolUse hook (Bash | PowerShell).
// Blocks `git add` / `git stage` / `git commit` when the files involved include
// .idea/, target/, *.iml, or likely secrets, or when staged content looks like a secret.
// Reads the hook payload from stdin; denies via hookSpecificOutput.permissionDecision.

const { spawnSync } = require('child_process');

const FORBIDDEN_PATHS = [
  [/(^|\/)\.idea(\/|$)/, '.idea/ (IDE settings)'],
  [/(^|\/)target(\/|$)/, 'target/ (build output)'],
  [/\.iml$/i, '*.iml (IDE module file)'],
  [/(^|\/)\.env(\.[^/]*)?$|\.env$/i, '.env file (secrets)'],
  [/\.(pem|key|p12|pfx|jks|keystore|crt)$/i, 'key/certificate file (secrets)'],
  [/(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/, 'SSH key (secrets)'],
  [/(^|\/)settings\.xml$/i, 'Maven settings.xml (may hold GitHub Packages credentials)'],
  [/(^|\/)credentials[^/]*$/i, 'credentials file (secrets)'],
  [/(^|\/)secrets?[^/]*\.(ya?ml|json|properties|txt)$/i, 'secrets file'],
  [/(^|\/)application-local\.(ya?ml|properties)$/i, 'application-local config (local secrets)'],
  [/(^|\/)\.claude\/settings\.local\.json$/, '.claude/settings.local.json (personal settings)'],
];

const SECRET_CONTENT = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, 'GitHub token'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS access key'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/, 'Slack token'],
  [/jdbc:[a-z]+:\/\/[^\s'"]*:[^\s'"@${}]+@/i, 'JDBC URL with inline password'],
  // password/secret/token assignments with a literal value (placeholders like ${DB_PASSWORD} are fine)
  [/\b(password|passwd|secret|api[_-]?key|access[_-]?token)\b["']?\s*[:=]\s*["']?(?!\$\{)(?!["']?\s*$)[^\s"'#]{4,}/i, 'hard-coded password/secret'],
];

function readStdin() {
  try { return require('fs').readFileSync(0, 'utf8'); } catch { return ''; }
}

function git(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  return { ok: r.status === 0, out: (r.stdout || '').trim() };
}

// Minimal shell-ish tokenizer: splits a segment into words, honouring quotes.
function tokenize(s) {
  const out = []; let cur = ''; let q = null; let has = false;
  for (const ch of s) {
    if (q) { if (ch === q) q = null; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { q = ch; has = true; continue; }
    if (/\s/.test(ch)) { if (has || cur) out.push(cur); cur = ''; has = false; continue; }
    cur += ch;
  }
  if (has || cur) out.push(cur);
  return out;
}

function norm(p) { return p.replace(/\\/g, '/').replace(/^\.\//, ''); }

function forbiddenReasons(paths) {
  const hits = [];
  for (const p of paths.map(norm)) {
    for (const [re, why] of FORBIDDEN_PATHS) {
      if (re.test(p)) { hits.push(`${p}  -> ${why}`); break; }
    }
  }
  return hits;
}

function deny(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }));
  process.exit(0);
}

const payload = (() => { try { return JSON.parse(readStdin() || '{}'); } catch { return {}; } })();
const command = (payload.tool_input && payload.tool_input.command) || '';
const cwd = payload.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
if (!/\bgit\b/.test(command)) process.exit(0);

// Split chained commands: &&, ||, ;, |, newlines.
const segments = command.split(/&&|\|\||;|\||\r?\n/);
const problems = [];

for (const seg of segments) {
  const tokens = tokenize(seg.trim());
  const gi = tokens.findIndex(t => t === 'git' || /(^|[\\/])git(\.exe)?$/i.test(t));
  if (gi < 0) continue;
  // Skip git global options (-C dir, -c k=v, --no-pager, ...)
  let i = gi + 1; let gitCwd = cwd;
  while (i < tokens.length && tokens[i].startsWith('-')) {
    if (tokens[i] === '-C' && tokens[i + 1]) { gitCwd = require('path').resolve(cwd, tokens[i + 1]); i += 2; continue; }
    if (tokens[i] === '-c') { i += 2; continue; }
    i++;
  }
  const sub = tokens[i];
  const args = tokens.slice(i + 1);

  if (sub === 'add' || sub === 'stage') {
    // Ask git exactly what would be staged.
    const dry = git(['add', '--dry-run', '--ignore-missing', ...args.filter(a => a !== '-n' && a !== '--dry-run')], gitCwd);
    let files = [];
    if (dry.ok || dry.out) {
      files = dry.out.split(/\r?\n/).map(l => (l.match(/^add '(.*)'$/) || [])[1]).filter(Boolean);
    }
    // Also check the literal pathspecs, in case the dry run failed or the file is ignored but forced.
    files.push(...args.filter(a => !a.startsWith('-')));
    problems.push(...forbiddenReasons(files));
  } else if (sub === 'commit') {
    const all = args.some(a => a === '-a' || a === '--all' || /^-[a-zA-Z]*a[a-zA-Z]*$/.test(a) && !a.startsWith('--'));
    const files = git(['diff', '--cached', '--name-only'], gitCwd).out.split(/\r?\n/).filter(Boolean);
    if (all) files.push(...git(['diff', '--name-only'], gitCwd).out.split(/\r?\n/).filter(Boolean));
    // Pathspecs given after `--` or as bare args (git commit path/to/file)
    const msgFlags = new Set(['-m', '--message', '-F', '--file', '-C', '-c', '--author', '--date', '--fixup', '--squash', '-t', '--template', '--trailer']);
    for (let k = 0; k < args.length; k++) {
      if (msgFlags.has(args[k])) { k++; continue; }
      if (!args[k].startsWith('-')) files.push(args[k]);
    }
    problems.push(...forbiddenReasons(files));

    // Scan the content that is about to be committed for secret-looking lines.
    const diff = git(['diff', '--cached', '-U0', ...(all ? ['HEAD'] : [])], gitCwd).out;
    let file = '';
    for (const line of diff.split(/\r?\n/)) {
      const m = line.match(/^\+\+\+ b\/(.*)$/);
      if (m) { file = m[1]; continue; }
      if (!line.startsWith('+') || line.startsWith('+++')) continue;
      for (const [re, why] of SECRET_CONTENT) {
        if (re.test(line)) { problems.push(`${file}: looks like a ${why}`); break; }
      }
    }
  }
}

if (problems.length) {
  const unique = [...new Set(problems)];
  deny(
    'Blocked by .claude/hooks/block-forbidden-git.js: CLAUDE.md forbids committing .idea/, target/, *.iml or secrets.\n' +
    unique.map(p => '  - ' + p).join('\n') +
    '\nUnstage/exclude these paths (e.g. `git restore --staged <path>`, add them to .gitignore) and stage only the intended files by name.'
  );
}
process.exit(0);
