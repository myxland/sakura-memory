#!/usr/bin/env python3
"""C 视觉回归：比较 baseline/current 同名 PNG 的像素差。"""
import sys
from pathlib import Path
from PIL import Image, ImageChops

baseline = Path(sys.argv[1] if len(sys.argv) > 1 else 'test-report/visual-baseline')
current = Path(sys.argv[2] if len(sys.argv) > 2 else 'test-report/visual')
threshold = float(sys.argv[3]) if len(sys.argv) > 3 else 0.12

rows = []
for b in sorted(baseline.glob('*.png')):
    c = current / b.name
    if not c.exists():
        rows.append((b.name, 'missing', 1.0))
        continue
    try:
        a = Image.open(b).convert('RGB')
        d = Image.open(c).convert('RGB')
        if a.size != d.size:
            rows.append((b.name, f'size {a.size}->{d.size}', 1.0))
            continue
        diff = ImageChops.difference(a, d)
        total = a.size[0] * a.size[1] * 3
        changed = sum(1 for px in diff.getdata() for v in px if v > 8)
        ratio = changed / total
        rows.append((b.name, 'ok' if ratio <= threshold else 'changed', ratio))
    except Exception as e:
        rows.append((b.name, 'error ' + str(e), 1.0))

for name, status, ratio in rows:
    print(f'{name}: {status} {ratio:.4f}')
bad = [r for r in rows if r[1] != 'ok']
print(f'合计 {len(rows)} 张，异常 {len(bad)}')
sys.exit(1 if bad else 0)
