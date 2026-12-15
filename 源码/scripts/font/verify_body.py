from fontTools.ttLib import TTFont
text=open(r'D:\DMGAME\_fontwork\body-text.txt',encoding='utf-8').read()
for style in ('Regular','Medium','SemiBold'):
    f=TTFont(rf'D:\DMGAME\_fontwork\FlipsideTextSC-{style}.ttf')
    cmap=f.getBestCmap()
    missing=sorted({c for c in text if ord(c) not in cmap})
    print(style, 'missing', len(missing), ''.join(missing[:30]), 'name', f['name'].getDebugName(1), '|', f['name'].getDebugName(13)[:60])
