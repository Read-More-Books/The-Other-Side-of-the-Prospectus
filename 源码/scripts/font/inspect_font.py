from fontTools.ttLib import TTFont
src=r"D:\DMGAME\_fontwork\package\files\noto-serif-sc-chinese-simplified-400-normal.woff2"
f=TTFont(src)
print('tables:', sorted(f.keys()))
print('sfntVersion:', f.sfntVersion, 'flavor:', f.flavor)
print('numGlyphs:', f['maxp'].numGlyphs)
print('upem:', f['head'].unitsPerEm)
print('name:', f['name'].getDebugName(1), '|', f['name'].getDebugName(2))
