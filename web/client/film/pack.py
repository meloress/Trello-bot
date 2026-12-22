"""python pack.py KADRLAR_PAPKASI CHIQISH.film [ENI] [SIFAT] — PNG kadrlarni WebP qilib bitta faylga ulaydi (Pillow kerak)."""
import glob, io, sys
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
src, out = sys.argv[1:3]; width = int(sys.argv[3]) if len(sys.argv) > 3 else 0; q = int(sys.argv[4]) if len(sys.argv) > 4 else 78
STILL = {44, 60, 120}  # ko'p turib qoladigan kadrlar — sifati balandroq
REST = range(44, 61)  # yozganda shu oraliqda to'xtaydi — SIFAT to'liq; qolgani faqat harakatda ko'rinadi, 13 past; kirish (61-119, sekundiga 48 ta) 26 past
END = 120  # shkaf ichida to'xtagan kadr: panel tayyor bo'lguncha turadi; telefonnikini 2 barobar aniq chizamiz
def enc(p):
    i = int(p[-7:-4])
    im = Image.open(p).convert('RGB')
    w = width * 2 if i == END else width
    if w: im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, 'WEBP', quality=q + 8 if i in STILL else q if i in REST else q - 26 if 60 < i <= END else q - 13, method=6); return b.getvalue()
fs = sorted(glob.glob(src + '/[0-9][0-9][0-9].png')); assert len(fs) == END + 1 + 32, len(fs)  # 000-120 va xato parol 150-181
with ThreadPoolExecutor(8) as t: parts = list(t.map(enc, fs))
open(out, 'wb').write(b''.join(parts)); print(out, len(parts), round(sum(map(len, parts)) / 1e6, 2), 'MB')
