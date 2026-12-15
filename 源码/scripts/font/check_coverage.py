from fontTools.ttLib import TTFont
chars = open(r'D:\DMGAME\_fontwork\game-chars.txt', encoding='utf-8').read()
f = TTFont(r'D:\DMGAME\_fontwork\package\files\noto-serif-sc-chinese-simplified-400-normal.woff2')
cmap = f.getBestCmap()
missing = sorted({c for c in chars if ord(c) not in cmap and not c.isspace()})
print('game chars', len(chars), 'missing', len(missing))
print(''.join(missing))
