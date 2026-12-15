# -*- coding: utf-8 -*-
"""Subset Noto Serif SC (OFL-1.1) into Flipside Text SC, three weights."""
import os
from fontTools.ttLib import TTFont
from fontTools import subset

WORK = r'D:\DMGAME\_fontwork'
SRC = os.path.join(WORK, 'package', 'files',
                   'noto-serif-sc-chinese-simplified-{}-normal.woff2')

def collect_text():
    base = open(os.path.join(WORK, 'game-chars.txt'), encoding='utf-8').read()
    extra = []
    # printable ASCII
    extra += [chr(c) for c in range(0x20, 0x7F)]
    # fullwidth forms
    extra += [chr(c) for c in range(0xFF01, 0xFF5F)]
    # CJK punctuation / symbols commonly used by the UI and data
    extra += list('，。、；：？！“”‘’（）【】《》〈〉「」『』…—·～￥％‰°℃○●◎△▲□■◇◆★☆※→←↑↓↔〔〕〖〗')
    extra += list('〇一二三四五六七八九十百千万亿')
    # runtime strings that may not appear verbatim in the data files
    extra += list('第周星期学期年月日春夏秋冬寒暑假上午下午晚今天明天昨天时分秒个位次名分'
                  '课程教师教授同学朋友家人父母爸妈男女老少主角状态属性值进度条档案编号'
                  '录取通知书学生证火车票底片胶片校园印刷油墨刻版盖章原件复印件'
                  '当前目标未达成已解锁未解锁继续返回确认取消保存读取设置音量文字速度'
                  '减少动态全屏退出游戏标题结束毕业成绩单图鉴账本关系假期节点考试'
                  '挂科压力精力金钱好感智力体质魅力经验值')
    seen = []
    s = set()
    for ch in base + ''.join(extra):
        if ch not in s:
            s.add(ch)
            seen.append(ch)
    return ''.join(seen)

def rename(font, weight, style):
    family = 'Flipside Text SC'
    ps = 'FlipsideTextSC-' + style
    unique = f'{family} {style} 1.000; 2026; DMGM'
    full = f'{family} {style}'
    name = font['name']
    name.setName(family, 1, 3, 1, 0x409)
    name.setName(style, 2, 3, 1, 0x409)
    name.setName(unique, 3, 3, 1, 0x409)
    name.setName(full, 4, 3, 1, 0x409)
    name.setName('Version 1.000', 5, 3, 1, 0x409)
    name.setName(ps, 6, 3, 1, 0x409)
    name.setName('DMGAME / Adobe', 8, 3, 1, 0x409)
    name.setName('Adobe', 9, 3, 1, 0x409)
    name.setName('https://openfontlicense.org', 11, 3, 1, 0x409)
    name.setName(
        'SIL Open Font License 1.1. This file is a modified subset of Noto Serif SC '
        '(Copyright 2017-2024 Adobe, https://github.com/notofonts/noto-cjk), renamed '
        'Flipside Text SC for the Flipside project. The subset remains under OFL-1.1; '
        'see OFL.txt for the full license text.',
        13, 3, 1, 0x409)
    name.setName('https://openfontlicense.org', 14, 3, 1, 0x409)
    name.setName(family, 16, 3, 1, 0x409)
    name.setName(style, 17, 3, 1, 0x409)
    font['OS/2'].usWeightClass = weight
    font['OS/2'].fsSelection = (font['OS/2'].fsSelection & ~0x21) | 0x40
    font['head'].macStyle &= ~0x1
    font['post'].formatType = 3

def build(weight, style):
    src = SRC.format(weight)
    font = TTFont(src)
    font.flavor = None
    cmap = font.getBestCmap()
    text = ''.join(c for c in collect_text() if ord(c) in cmap)
    opts = subset.Options()
    opts.hinting = False
    opts.glyph_names = False
    opts.layout_features = []
    opts.drop_tables = ['BASE', 'GDEF', 'GPOS', 'GSUB', 'STAT', 'vhea', 'vmtx', 'gasp']
    opts.name_IDs = ['*']
    opts.name_legacy = True
    opts.name_languages = ['*']
    opts.recommended_glyphs = True
    opts.notdef_outline = True
    opts.symbol_cmap = True
    opts.legacy_cmap = True
    subsetter = subset.Subsetter(options=opts)
    subsetter.populate(text=text)
    subsetter.subset(font)
    rename(font, weight, style)
    stem = os.path.join(WORK, f'FlipsideTextSC-{style}')
    font.flavor = None
    font.save(stem + '.ttf')
    font.flavor = 'woff2'
    font.save(stem + '.woff2')
    print(style, 'glyphs', font['maxp'].numGlyphs,
          'ttf', os.path.getsize(stem + '.ttf'),
          'woff2', os.path.getsize(stem + '.woff2'))

if __name__ == '__main__':
    src_font = TTFont(SRC.format(400))
    cmap = src_font.getBestCmap()
    text = ''.join(c for c in collect_text() if ord(c) in cmap)
    print('chars', len(text))
    open(os.path.join(WORK, 'body-text.txt'), 'w', encoding='utf-8').write(text)
    for weight, style in ((400, 'Regular'), (500, 'Medium'), (600, 'SemiBold')):
        build(weight, style)
