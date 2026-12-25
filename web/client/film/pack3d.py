"""python pack3d.py obj KADRLAR_PAPKASI CHIQISH — buyumlar: small.webp (hammasi bitta rasmda, o'rta kadr) va NOM.webp (25 kadr yonma-yon)
python pack3d.py line KADRLAR_PAPKASI CHIQISH — line.mp4 va line.webp (birinchi kadr). ffmpeg va Pillow kerak."""
import sys, glob, os, subprocess
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
kind, src, out = sys.argv[1:4]; os.makedirs(out, exist_ok=True)
if kind == 'line':
    Image.open(f'{src}/000.png').convert('RGB').save(f'{out}/line.webp', quality=80, method=6)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', '30', '-i', f'{src}/%03d.png', '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '25', '-pix_fmt', 'yuv420p', '-tune', 'animation',
                    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-vf', 'scale=out_color_matrix=bt709', '-movflags', '+faststart', '-an', f'{out}/line.mp4'], check=True)
else:
    names = sorted({os.path.basename(f)[:-7] for f in glob.glob(src + '/*-12.png')}); C, S, N = 7, 112, 25
    at = Image.new('RGBA', (C * S, -(-len(names) // C) * S))
    for i, n in enumerate(names): at.paste(Image.open(f'{src}/{n}-12.png').resize((S, S), Image.LANCZOS), (i % C * S, i // C * S))
    at.save(f'{out}/small.webp', quality=88, method=6)
    def strip(n):
        fs = [Image.open(f'{src}/{n}-{i:02d}.png') for i in range(N)]; P = fs[0].width; im = Image.new('RGBA', (P * N, P))
        for i, f in enumerate(fs): im.paste(f, (i * P, 0))
        im.save(f'{out}/{n}.webp', quality=74, alpha_quality=80, method=6)
    with ThreadPoolExecutor(8) as t: list(t.map(strip, names))
    print(','.join(names))
for f in sorted(os.listdir(out)): print(f, os.path.getsize(f'{out}/{f}') // 1024, 'KB')
