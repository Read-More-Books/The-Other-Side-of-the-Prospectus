const fs = require('fs');
const path = require('path');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) out[a.slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  }
  return out;
}

function readGlb(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
  const total = buf.readUInt32LE(8);
  let off = 12;
  let json = null;
  let bin = Buffer.alloc(0);
  while (off < total) {
    const len = buf.readUInt32LE(off);
    const type = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
    else if (type === 0x004e4942) bin = Buffer.from(data);
    off += 8 + len;
  }
  if (!json) throw new Error('GLB has no JSON chunk');
  return { json, bin };
}

function pad4(buf, fill = 0) {
  const rem = buf.length % 4;
  return rem === 0 ? buf : Buffer.concat([buf, Buffer.alloc(4 - rem, fill)]);
}

function writeGlb(file, json, bin) {
  const jsonBuf = pad4(Buffer.from(JSON.stringify(json), 'utf8'), 0x20);
  const binBuf = pad4(bin, 0);
  json.buffers = json.buffers || [{ byteLength: 0 }];
  json.buffers[0].byteLength = binBuf.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + binBuf.length, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(jsonBuf.length, 0);
  jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(binBuf.length, 0);
  bh.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(file, Buffer.concat([header, jh, jsonBuf, bh, binBuf]));
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = __dirname;
  const glbPath = path.resolve(args.glb || path.join(root, 'build', 'desk_warm_3d.pre-ao.glb'));
  const manifestPath = path.resolve(args.manifest || path.join(root, 'build', 'manifest.generated.json'));
  const outPath = path.resolve(args.out || path.join(root, '..', '..', 'src', 'renderer', 'assets', 'desk3d', 'desk_warm_3d.glb'));
  const strength = args.strength !== undefined ? Number(args.strength) : 0.65;
  if (!fs.existsSync(glbPath)) throw new Error(`missing GLB: ${glbPath}`);
  if (!fs.existsSync(manifestPath)) throw new Error(`missing manifest: ${manifestPath}`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  let { json, bin } = readGlb(glbPath);
  json.images = json.images || [];
  json.textures = json.textures || [];
  json.samplers = json.samplers || [];
  json.bufferViews = json.bufferViews || [];
  json.materials = json.materials || [];

  let sampler = json.samplers.find((s) => s.wrapS === 10497 && s.wrapT === 10497 && s.magFilter === 9729);
  if (!sampler) {
    sampler = { magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 };
    json.samplers.push(sampler);
  }
  const samplerIndex = json.samplers.indexOf(sampler);
  const matByName = new Map(json.materials.map((m, i) => [m.name, i]));

  const props = manifest.props || {};
  const added = [];
  for (const [prop, entry] of Object.entries(props)) {
    if (!entry.ao) continue;
    const aoFile = path.resolve(root, entry.ao);
    if (!fs.existsSync(aoFile)) throw new Error(`missing AO for ${prop}: ${aoFile}`);
    const png = fs.readFileSync(aoFile);
    // The manifest points at tools/desk_props/bake/ao/<prop>.png.
    const view = { buffer: 0, byteOffset: bin.length, byteLength: png.length };
    json.bufferViews.push(view);
    const viewIndex = json.bufferViews.length - 1;
    bin = Buffer.concat([bin, png]);
    while (bin.length % 4 !== 0) bin = Buffer.concat([bin, Buffer.alloc(1)]);
    const image = { bufferView: viewIndex, mimeType: 'image/png', name: `AO_${prop}` };
    json.images.push(image);
    const texture = { sampler: samplerIndex, source: json.images.length - 1, name: `AO_${prop}` };
    json.textures.push(texture);
    const texIndex = json.textures.length - 1;
    for (const matName of entry.materials || []) {
      const mi = matByName.get(matName);
      if (mi === undefined) {
        console.warn(`[embed_ao] material not found: ${matName}`);
        continue;
      }
      json.materials[mi].occlusionTexture = { index: texIndex, texCoord: 0, strength };
    }
    added.push({ prop, texIndex, bytes: png.length });
  }

  writeGlb(outPath, json, bin);
  console.log(`EMBED ${outPath} props=${added.length} textures=${json.textures.length} bytes=${fs.statSync(outPath).size}`);
  for (const a of added) console.log(`  ${a.prop}: tex#${a.texIndex} ao=${a.bytes}B`);
}

main();
