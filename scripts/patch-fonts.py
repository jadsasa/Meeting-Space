"""เพิ่ม glyph ว่างความกว้าง 0 ให้ U+200B (zero-width space) ในฟอนต์ไทยสำหรับ PDF

ใช้แทรกจุดตัดคำภาษาไทยใน pdfmake โดยไม่ให้แสดงเป็นกล่องสี่เหลี่ยม
ฟอนต์ Sarabun/Prompt ใช้สัญญาอนุญาต SIL OFL 1.1 (ไม่มี Reserved Font Name) จึงแก้ไขได้
รัน: pip install fonttools && python3 scripts/patch-fonts.py
"""
import glob
from fontTools.ttLib import TTFont
from fontTools.pens.ttGlyphPen import TTGlyphPen

for path in sorted(glob.glob('public/fonts/*.ttf')):
    font = TTFont(path)
    cmap = font.getBestCmap()
    if 0x200B in cmap:
        print('skip', path)
        continue
    name = 'uni200B'
    order = font.getGlyphOrder()
    if name not in order:
        font.setGlyphOrder(order + [name])
        font['glyf'][name] = TTGlyphPen(None).glyph()
        font['hmtx'][name] = (0, 0)
        if 'post' in font and hasattr(font['post'], 'extraNames'):
            pass
    for table in font['cmap'].tables:
        if table.isUnicode():
            table.cmap[0x200B] = name
    font['maxp'].numGlyphs = len(font.getGlyphOrder())
    font.save(path)
    print('patched', path)
