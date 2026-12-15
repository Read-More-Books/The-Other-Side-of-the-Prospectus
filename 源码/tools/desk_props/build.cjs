#!/usr/bin/env node
/**
 * One-click rebuild for the hand-made desk props.
 *
 *   node tools/desk_props/build.cjs --only notebook,lamp
 *   node tools/desk_props/build.cjs --all
 *   node tools/desk_props/build.cjs --only books --no-bake
 *
 * BLENDER_EXE can override the Blender path (default D:\\blender\\blender.exe).
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = __dirname;
const project = path.resolve(root, '..', '..');
const blender = process.env.BLENDER_EXE || 'D:\\blender\\blender.exe';
const preAo = path.join(root, 'build', 'desk_warm_3d.pre-ao.glb');
const asset = path.join(project, 'src', 'renderer', 'assets', 'desk3d', 'desk_warm_3d.glb');
const manifest = path.join(root, 'build', 'manifest.generated.json');

const raw = process.argv.slice(2);
const noBake = raw.includes('--no-bake');
const outArg = raw.includes('--out') ? path.resolve(raw[raw.indexOf('--out') + 1]) : preAo;
const forward = [];
for (let i = 0; i < raw.length; i += 1) {
  const a = raw[i];
  if (a === '--all') continue;
  if (a === '--out') { i += 1; continue; }
  forward.push(a);
}
forward.push('--out', outArg);

function run(cmd, args) {
  console.log(`\n$ ${cmd} ${args.map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' ')}`);
  const res = spawnSync(cmd, args, { stdio: 'inherit', cwd: project });
  if (res.status !== 0) process.exit(res.status || 1);
}

if (!fs.existsSync(blender)) {
  console.error(`Blender not found: ${blender}\nSet BLENDER_EXE to blender.exe.`);
  process.exit(1);
}

run(blender, ['-b', '--python-exit-code', '1', '-P', path.join(root, 'build_desk_props.py'), '--', ...forward]);

if (noBake || !fs.existsSync(manifest)) {
  fs.mkdirSync(path.dirname(outArg), { recursive: true });
  fs.copyFileSync(outArg, asset);
  console.log(`COPY ${asset} (no AO)`);
} else {
  run(process.execPath, [path.join(root, 'embed_ao.cjs'), '--glb', outArg, '--manifest', manifest, '--out', asset]);
  const data = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  for (const [prop, entry] of Object.entries(data.props || {})) {
    if (!entry.light) continue;
    const src = path.join(root, entry.light);
    if (!fs.existsSync(src)) continue;
    const dst = path.join(project, 'src', 'renderer', 'assets', 'desk3d', `${prop}_light.png`);
    fs.copyFileSync(src, dst);
    console.log(`LIGHT ${dst} (${fs.statSync(dst).size}B)`);
  }
}

console.log(`\nGLB ${asset} ${fs.statSync(asset).size}B`);
