from fontTools.ttLib import TTFont
for n in ('FlipsideDisplay-Label','FlipsideDisplay-Regular','FlipsideDisplay-Heavy'):
    f=TTFont(rf'D:\DMGAME\_fontwork\{n}.ttf'); f.flavor='woff2'; f.save(rf'D:\DMGAME\_fontwork\{n}.woff2')
    print('ok',n)
