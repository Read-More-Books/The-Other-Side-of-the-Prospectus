from fontTools.ttLib import TTFont
f=TTFont(r'D:\DMGAME\_fontwork\NotoSerifSC-400.ttf')
print('tables', sorted(f.keys()))
print('upem', f['head'].unitsPerEm, 'macStyle', f['head'].macStyle)
print('hhea', f['hhea'].ascent, f['hhea'].descent, f['hhea'].lineGap)
print('os2', f['OS/2'].sTypoAscender, f['OS/2'].sTypoDescender, f['OS/2'].sTypoLineGap, f['OS/2'].usWinAscent, f['OS/2'].usWinDescent, f['OS/2'].usWeightClass)
print('names:')
for nid in (0,1,2,4,6,13,14):
    print(nid, repr(f['name'].getDebugName(nid)))
print('numGlyphs', f['maxp'].numGlyphs)
