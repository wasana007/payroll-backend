#!/usr/bin/env node
// PostToolUse hook (Edit | Write | MultiEdit).
// After a file edit, runs `mvn test` for the tests that cover the changed file:
//   - src/test/java/**/FooTest.java      -> -Dtest=FooTest
//   - src/main/java/**/Foo.java          -> -Dtest=FooTest (+FooIT) if such a test exists
//   - pom.xml, src/main/resources/**     -> full `mvn test`
//   - anything else                       -> nothing
// On failure it reports the tail of the Maven output back to Claude (decision: block).
// Maven is found via $MVN_CMD, then PATH, then $MAVEN_HOME/bin.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function readStdin() { try { return fs.readFileSync(0, 'utf8'); } catch { return ''; } }
function emit(obj) { process.stdout.write(JSON.stringify(obj)); process.exit(0); }

const payload = (() => { try { return JSON.parse(readStdin() || '{}'); } catch { return {}; } })();
const projectDir = process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd();
const filePath = (payload.tool_input && (payload.tool_input.file_path || payload.tool_input.notebook_path))
  || (payload.tool_response && payload.tool_response.filePath) || '';
if (!filePath) process.exit(0);

const rel = path.relative(projectDir, path.resolve(projectDir, filePath)).replace(/\\/g, '/');
if (rel.startsWith('..')) process.exit(0); // outside the project

function findTests(dir, names, acc = []) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) findTests(p, names, acc);
    else if (names.has(e.name)) acc.push(e.name.replace(/\.java$/, ''));
  }
  return acc;
}

let testArg = null;   // null = full suite
let reason = '';
if (/^src\/test\/java\/.+\.java$/.test(rel)) {
  const cls = path.basename(rel, '.java');
  if (!/(Test|Tests|IT)$/.test(cls)) process.exit(0); // test helper/fixture, not a test class
  testArg = cls; reason = `changed test ${cls}`;
} else if (/^src\/main\/java\/.+\.java$/.test(rel)) {
  const cls = path.basename(rel, '.java');
  const tests = findTests(path.join(projectDir, 'src', 'test', 'java'),
    new Set([`${cls}Test.java`, `${cls}Tests.java`, `${cls}IT.java`]));
  if (!tests.length) {
    emit({
      hookSpecificOutput: {
        hookEventName: 'PostToolUse',
        additionalContext: `No test class found for ${rel} (looked for ${cls}Test/${cls}IT). CLAUDE.md: every behaviour change needs a test.`,
      },
    });
  }
  testArg = tests.join(','); reason = `tests for ${cls}`;
} else if (rel === 'pom.xml' || /^src\/main\/resources\//.test(rel)) {
  testArg = null; reason = `${rel} changed, running the full suite`;
} else {
  process.exit(0);
}

function resolveMvn() {
  if (process.env.MVN_CMD) return process.env.MVN_CMD;
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['mvn'], { encoding: 'utf8', windowsHide: true });
  if (which.status === 0 && which.stdout.trim()) return 'mvn';
  if (process.env.MAVEN_HOME) {
    const cand = path.join(process.env.MAVEN_HOME, 'bin', process.platform === 'win32' ? 'mvn.cmd' : 'mvn');
    if (fs.existsSync(cand)) return `"${cand}"`;
  }
  return null;
}

const mvn = resolveMvn();
if (!mvn) {
  emit({
    systemMessage: 'test-changed-file hook: Maven not found (not on PATH; MAVEN_HOME has no bin/mvn). Set MVN_CMD or fix PATH/MAVEN_HOME.',
  });
}

const args = ['-q', 'test'];
if (testArg) args.push(`-Dtest="${testArg}"`, '-Dsurefire.failIfNoSpecifiedTests=false');
const cmdline = `${mvn} ${args.join(' ')}`;

const r = spawnSync(cmdline, { cwd: projectDir, shell: true, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
const output = `${r.stdout || ''}${r.stderr || ''}`;

if (r.status === 0) {
  emit({ systemMessage: `mvn test passed (${reason}): ${cmdline}` });
}

const tail = output.split(/\r?\n/).filter(l => l.trim()).slice(-60).join('\n');
const depProblem = /Could not resolve dependencies|event-contracts|401 Unauthorized/i.test(output);
emit({
  decision: 'block',
  reason:
    `mvn test FAILED after editing ${rel} (${reason}).\nCommand: ${cmdline}\n` +
    (depProblem ? 'Looks like a dependency resolution problem (event-contracts from GitHub Packages needs github credentials in ~/.m2/settings.xml), not a test failure.\n' : '') +
    `--- last lines of output ---\n${tail}`,
});
