#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  Claude Code PreToolUse hook: protects the hardware fan safety gate.
// ════════════════════════════════════════════════════════════════════════════
// The app once sent fan level 0 to the BIOS and the fans stopped. The files below
// hold the hard 800 RPM floor and its enforcement. AI agents may READ them but must
// never change, move or delete them, or switch off the git hook that guards them.
// Exit code 2 blocks the tool call and shows the message to the agent.

const PROTECTED = [
  'src-tauri/src/core/fan_guard.rs',
  'src-tauri/resources/OmenHwCtl.ps1',
  'src-tauri/build.rs',
  '.claude/settings.json',
  '.claude/hooks/protect-fan-guard.cjs',
  '.githooks/pre-commit',
  '.github/CODEOWNERS',
];

// Fragments that identify a protected file inside a shell command.
const SHELL_MARKERS = [
  'fan_guard.rs',
  'omenhwctl.ps1',
  'build.rs',
  '.claude/settings',
  '.claude\\settings',
  'protect-fan-guard',
  '.githooks',
  'codeowners',
];

// Shell operations that can modify files or git state.
const WRITE_OPS = new RegExp(
  [
    '(?<![-=])>',                               // redirection (not -> or =>)
    '\\btee\\b',
    '\\bsed\\b[^|;&]*\\s-[a-z]*i',
    '\\bperl\\b[^|;&]*\\s-[a-z]*i',
    '\\b(set|add|clear)-content\\b',
    '\\bout-file\\b',
    '\\b(remove|move|copy|rename|new)-item\\b',
    '\\b(rm|mv|cp|del|erase|ren|move|copy|truncate|dd|install|ln|chmod|attrib|icacls|takeown)\\b',
    '\\bgit\\s+(checkout|restore|rm|mv|reset|stash|apply|am|cherry-pick|revert|update-index|switch|clean)\\b',
    '\\bwriteall',
    '\\.write\\(',
    '\\b(python|python3|py|node|ruby|awk|pwsh|powershell)\\b',
  ].join('|'),
  'i'
);

const OVERRIDE_VAR = 'VICTUS_FAN_GUARD_OWNER_APPROVED';

function block(reason) {
  process.stderr.write(
    `BLOCKED by the fan safety gate hook: ${reason}\n` +
      'These files enforce the hard 800 RPM fan floor (the app once stopped the fans and the laptop reached 65 °C).\n' +
      'Do not edit, move or delete them, and do not work around this hook. Reading them with the Read tool is fine.\n' +
      'If the task truly needs a change here, stop and ask the project owner to make it.\n'
  );
  process.exit(2);
}

const norm = (s) => String(s || '').replace(/\\/g, '/').toLowerCase();

let raw = '';
process.stdin.on('data', (d) => (raw += d));
process.stdin.on('end', () => {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    process.exit(0);
  }
  const tool = data.tool_name || '';
  const input = data.tool_input || {};

  // File-editing tools: compare the target path against the protected list.
  const filePath = input.file_path || input.notebook_path || input.path;
  if (filePath && /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) {
    const target = norm(filePath);
    const hit = PROTECTED.find((p) => target === norm(p) || target.endsWith('/' + norm(p)));
    if (hit) block(`${tool} on protected file ${hit}`);
    process.exit(0);
  }

  // Shell tools: look for writes to protected files and for hook bypasses.
  if (/^(Bash|PowerShell)$/.test(tool)) {
    const cmd = String(input.command || '');
    const lower = cmd.toLowerCase();

    if (lower.includes(OVERRIDE_VAR.toLowerCase())) {
      block(`the owner-only override ${OVERRIDE_VAR} may not be set by an agent`);
    }
    if (/--no-verify\b/.test(lower) || /\bgit\b[^|;&]*\s-n\b[^|;&]*\bcommit\b|\bgit\s+commit\b[^|;&]*\s-[a-z]*n\b/.test(lower)) {
      block('skipping git hooks (--no-verify) is not allowed');
    }
    if (lower.includes('hookspath') && !/^\s*git\s+config\s+(--local\s+)?core\.hookspath\s+\.githooks\s*$/.test(lower)) {
      block('changing core.hooksPath would disable the fan safety pre-commit hook');
    }
    const marker = SHELL_MARKERS.find((m) => lower.includes(m));
    if (marker && WRITE_OPS.test(cmd)) {
      block(`shell command may modify a protected file (matched "${marker}")`);
    }
  }
  process.exit(0);
});
