# Desk props pipeline

> 周计划页已改为 2.5D 分层视差，本目录仅作历史保留。

Hand-made replacements for the key desk props, built procedurally in Blender
and baked to AO. The room, desk, cameras, plan slots, labels, shortcuts
and layout are untouched.

## What is baked

- **AO is baked for every prop**. The three large props (books, lamp, noodles)
  keep 1024×1024; the small props use 512×512 so texture bandwidth stays inside
  the frame budget.
- The AO image is embedded in the GLB as a glTF `occlusionTexture` on the
  prop's cloned materials. It is **not** multiplied into the albedo.
- `baseColor`, `roughness`, `metalness` and authored normal maps stay editable
  material parameters.
- The indirect-light pilot for the notebook was rejected: the indirect pass was
  almost black and noisy at this room brightness, so it is not shipped. The
  script keeps an opt-in `--light` flag for future experiments.
- Dynamic SSAO is kept enabled; baked AO and SSAO are layered, not swapped.

## Build

Requires Blender 5.3+ (default `D:\blender\blender.exe`, override with
`BLENDER_EXE`).

```powershell
# All props, AO bake, embed AO, copy to the app asset
node tools/desk_props/build.cjs --all

# One or two props
node tools/desk_props/build.cjs --only notebook,lamp

# Geometry only, no bake (fast preview)
node tools/desk_props/build.cjs --only books --no-bake

# Validate node names, triangle budget, AO textures, material bindings
node tools/desk_props/validate_glb.cjs
```

Direct Blender invocations are also supported:

```powershell
D:\blender\blender.exe -b -P tools/desk_props/build_desk_props.py -- --only notebook,lamp
```

Outputs:

| Path | Purpose |
|---|---|
| `base/desk_warm_3d.base.glb` | Read-only 0.13.0 source scene |
| `build/desk_warm_3d.pre-ao.glb` | Blender export before AO embedding |
| `bake/ao/<prop>.png` | AO source images, kept for review/re-bake |
| `build/manifest.generated.json` | Prop → node/material/AO mapping |
| `src/renderer/assets/desk3d/desk_warm_3d.glb` | Shipped GLB |

## Adding a prop

1. Add a builder in `build_desk_props.py` and register its object in `BUILT`.
2. Keep the module root name used by `deskScene3d.ts` (`MODULE_NODES`). For a
   clickable prop this is mandatory; for pure decor it is not.
3. Add the prop to the finalize list in `main()` so it gets UVs, AO and
   material clones. Use existing material names where possible; the runtime
   classifies materials by name for procedural normal/roughness.
4. Add the node name to the required list in `validate_glb.cjs`.
5. Re-bake and re-export:

```powershell
node tools/desk_props/build.cjs --only <prop>
```

## Why moving a prop requires a re-bake

AO is baked in **world space**. The bake records which parts of the mesh see
the desk, the wall behind it, neighbouring books, the lamp shade, etc. If a
prop is moved, rotated or rescaled, those baked contact shadows and occlusion
gradients no longer line up with the geometry: the dark band under a book
stays where the old desk contact was, and the new contact gets no shadow. The
same happens if the desk height or the window/lamp direction changes. Moving a
prop therefore requires a re-bake; changing only its base colour, roughness or
metalness does not.

## Budget and current result

- Key props: ~35k triangles (old: ~76k); whole scene: ~77k (old: 117k).
- GLB: 7.09 MB (old 5.88 MB, +1.20 MB) with nine AO maps (3×1024, 6×512).
- 1280×720: 62.7 fps / 15.96 ms; 1024×640: 63.0 fps / 15.87 ms.
- Installer: 0.14.0 is ~1.7 MB larger than 0.13.0.
- Visible in the main composition: books, headphones, lamp, noodle cup,
  closed notebook, calendar, alarm. The open notebook sits below the bottom
  UI; the cork board is behind the book stack/briefing panel, so its rebuild
  is mostly visible in other camera views.
