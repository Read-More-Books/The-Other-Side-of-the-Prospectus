const fs = require('fs');
const path = require('path');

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
    else if (type === 0x004e4942) bin = data;
    off += 8 + len;
  }
  return { json, bin };
}

function main() {
  const file = process.argv[2] || path.join(__dirname, '..', '..', 'src', 'renderer', 'assets', 'desk3d', 'desk_warm_3d.glb');
  const { json, bin } = readGlb(file);
  // GLTFLoader sanitizes spaces to underscores at load time; validate the
  // names the runtime actually sees.
  const names = new Set((json.nodes || []).map((n) => String(n.name || '').replace(/\s+/g, '_')));
  const required = ['Book_stack_group', 'Book_stack_geometry', 'Noodle_cup_group', 'Headphones_group', 'Calendar_group', 'Calendar_printed_page', 'Cork_board_face', 'Cork_board_back', 'Board_pin_0', 'Board_pin_1', 'Board_pin_2', 'Board_pin_3', 'Alarm_clock_assembly', 'Lamp_assembly', 'Notebook_assembly', 'Closed_notebook_assembly'];
  const missing = required.filter((n) => !names.has(n));
  let tris = 0;
  for (const mesh of json.meshes || []) {
    for (const p of mesh.primitives) {
      if (p.indices !== undefined) tris += Math.round(json.accessors[p.indices].count / 3);
      else tris += Math.round(json.accessors[p.attributes.POSITION].count / 3);
    }
  }
  const aoTextures = (json.textures || []).filter((t) => String(t.name || '').startsWith('AO_'));
  const sizes = [];
  for (const t of aoTextures) {
    const img = json.images[t.source];
    const bv = json.bufferViews[img.bufferView];
    const png = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    const w = png.readUInt32BE(16);
    const h = png.readUInt32BE(20);
    sizes.push(`${img.name}:${w}x${h}`);
  }
  const occ = (json.materials || []).filter((m) => m.occlusionTexture).length;
  console.log(`GLB ${file}`);
  console.log(`  size=${fs.statSync(file).size} nodes=${(json.nodes || []).length} meshes=${(json.meshes || []).length} materials=${(json.materials || []).length}`);
  console.log(`  triangles=${tris} textures=${(json.textures || []).length} aoTextures=${aoTextures.length} occlusionMaterials=${occ}`);
  console.log(`  ao=${sizes.join(', ')}`);
  if (missing.length) {
    console.error(`  MISSING NODES: ${missing.join(', ')}`);
    process.exitCode = 1;
  }
  if (tris > 90000) {
    console.error(`  TRIANGLE BUDGET EXCEEDED: ${tris} > 90000`);
    process.exitCode = 1;
  }
  if (!missing.length) console.log('  VALIDATE PASS');
}

main();
