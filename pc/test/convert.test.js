// Office conversion: file names never become part of the PowerShell script, macros stay off, and the owner's own
// PowerPoint is left open. No Office is started here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { officeToPdf } from '../src/convert.js';

async function scriptFor(name) {
  let got;
  await officeToPdf(name, tmpdir(), (cmd, args, opts, done) => { got = { cmd, script: args.at(-1), env: opts.env }; done(null, '', ''); });
  return got;
}
const EVIL = 'a’);calc;$x=@(’';

test('H1: the file name is passed in the environment, never written into the script', async () => {
  for (const ext of ['docx', 'pptx']) {
    const { script, env } = await scriptFor(`${EVIL}.${ext}`);
    assert.ok(!script.includes('calc'), script);
    assert.equal(env.HUB_IN, `${EVIL}.${ext}`);
    assert.ok(env.HUB_OUT.endsWith(`${EVIL}.pdf`));
    assert.equal((await scriptFor(`other.${ext}`)).script, script, 'the script is constant');
  }
});

test('H1: a curly quote arrives unchanged in the real powershell.exe (harmless script, no Office)', { skip: process.platform !== 'win32' }, async () => {
  const { runPowerShell } = await import('../src/powershell.js');
  const name = `${EVIL}.docx`;
  const out = await new Promise((ok, fail) => runPowerShell('[Console]::OutputEncoding = [Text.Encoding]::UTF8; $env:HUB_IN', { HUB_IN: name }, {}, (e, stdout) => (e ? fail(e) : ok(stdout))));
  assert.equal(out.trim(), name);
  const lines = await new Promise((ok, fail) => runPowerShell('$env:HUB_LINKS -split [char]10', { HUB_LINKS: 'a\nb' }, {}, (e, stdout) => (e ? fail(e) : ok(stdout))));
  assert.deepEqual(lines.trim().split(/\r?\n/), ['a', 'b']); // how shortcut paths are passed
});

test('H2: macros are turned off before a file is opened', async () => {
  for (const ext of ['docx', 'pptx']) {
    const { script } = await scriptFor(`x.${ext}`);
    const at = script.indexOf('.AutomationSecurity = 3');
    assert.ok(at >= 0 && at < script.indexOf('.Open('), script);
  }
});

test('M5: PowerPoint is only closed when nothing else is open in it; a protected Word file fails instead of waiting', async () => {
  const ppt = (await scriptFor('x.pptx')).script;
  assert.match(ppt, /if \(\$a\.Presentations\.Count -eq 0\) \{ \$a\.Quit\(\) \}/);
  assert.match(ppt, /\$a\.AutomationSecurity = \$old/, 'the owner\'s setting is put back');
  assert.match((await scriptFor('x.docx')).script, /Documents\.Open\(\$env:HUB_IN, \$false, \$true, \$false, 'no-password'\)/);
});

test('H1: shortcut paths go the same way', async () => {
  const { shortcutTargets } = await import('../src/uploader/index.js');
  let got;
  const targets = await shortcutTargets([`${EVIL}.lnk`, 'b.lnk'], (cmd, args, opts, done) => { got = { script: args.at(-1), env: opts.env }; done(null, 'G:\\x\r\n'); });
  assert.ok(!got.script.includes('calc'));
  assert.equal(got.env.HUB_LINKS, `${EVIL}.lnk\nb.lnk`);
  assert.deepEqual(targets, ['G:\\x']);
});
