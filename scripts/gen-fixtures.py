#!/usr/bin/env python3
"""Generate E2E fixtures for XMediaViewer (CBZ + sidecar subtitles + SMB tree).

用法:
    python3 scripts/gen-fixtures.py [--out /tmp/xmv-fixtures]

说明:
- 纯 Python 生成 PNG 漫画页并打包为 CBZ（deflate/stored/中文名/损坏/无图/加密标志），无需 Pillow/ffmpeg。
- 同时生成 srt（UTF-8 / GB18030 / UTF-16LE BOM）、vtt、ass、ttml 字幕，文件名与 bbb.* 视频同名/带语言后缀。
- 视频素材 bbb.mp4 / bbb.webm 需提前放到 <out>/ 下（本项目从 test-videos.co.uk 公开测试视频下载）；
  bbb.mkv 可从 https://test-videos.co.uk/vids/bigbuckbunny/mkv/360/Big_Buck_Bunny_360_10s_1MB.mkv 下载。
  脚本会把存在的基础视频复制到 XMVTest/ 与 smb-share/（含 SMB 子目录 Anime/2026）。
- 长视频（续播验证）可在模拟器中用 `adb shell screenrecord --time-limit 32 ...` 录制生成；
  Zip64/数据描述符等二进制边界由 Jest 单测（__tests__/zip.test.ts）合成验证。
"""

import argparse
import os
import shutil
import struct
import zipfile
import zlib

DIGITS = {
    '1': [[0, 1, 0], [1, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0], [1, 1, 1]],
    '2': [[1, 1, 1], [0, 0, 1], [0, 0, 1], [1, 1, 1], [1, 0, 0], [1, 0, 0], [1, 1, 1]],
    '3': [[1, 1, 1], [0, 0, 1], [0, 0, 1], [1, 1, 1], [0, 0, 1], [0, 0, 1], [1, 1, 1]],
    '4': [[1, 0, 1], [1, 0, 1], [1, 0, 1], [1, 1, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1]],
    '5': [[1, 1, 1], [1, 0, 0], [1, 0, 0], [1, 1, 1], [0, 0, 1], [0, 0, 1], [1, 1, 1]],
}
COLORS = [(42, 96, 200), (30, 140, 110), (170, 70, 60), (120, 60, 170), (190, 130, 30)]


def write_png(path, w, h, bg, digit):
    scale = min(w, h) // 12
    gw, gh = 3 * scale, 7 * scale
    ox, oy = (w - gw) // 2, (h - gh) // 2
    glyph = DIGITS[digit]
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        gy = (y - oy) // scale
        for x in range(w):
            gx = (x - ox) // scale
            on = 0 <= gy < 7 and 0 <= gx < 3 and glyph[gy][gx] == 1
            if on:
                raw += bytes((255, 255, 255))
            elif x < 12 or x >= w - 12 or y < 12 or y >= h - 12:
                raw += bytes((255, 255, 255))
            else:
                raw += bytes((bg[0], bg[1], min(255, bg[2] + y // 6)))

    def chunk(tag, data):
        return (
            struct.pack('>I', len(data))
            + tag
            + data
            + struct.pack('>I', zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)
    png = (
        b'\x89PNG\r\n\x1a\n'
        + chunk(b'IHDR', ihdr)
        + chunk(b'IDAT', zlib.compress(bytes(raw), 9))
        + chunk(b'IEND', b'')
    )
    with open(path, 'wb') as f:
        f.write(png)


def make_cbz(path, out_dir, names, heights, compression=zipfile.ZIP_DEFLATED, junk=False):
    with zipfile.ZipFile(path, 'w') as z:
        if junk:
            z.writestr('__MACOSX/._junk.png', b'junk')
        for i, (name, h) in enumerate(zip(names, heights)):
            p = os.path.join(out_dir, f'_tmp_{os.getpid()}_{i}.png')
            write_png(p, 600, h, COLORS[i % len(COLORS)], str(i + 1))
            z.write(p, name, compress_type=compression)
            os.remove(p)
        if junk:
            z.writestr('readme.txt', 'not an image')


def make_fixtures(out):
    test_dir = os.path.join(out, 'XMVTest')
    share_dir = os.path.join(out, 'smb-share')
    os.makedirs(test_dir, exist_ok=True)
    os.makedirs(os.path.join(share_dir, 'Anime', '2026'), exist_ok=True)

    make_cbz(os.path.join(test_dir, '冒险漫画-第01卷.cbz'), test_dir,
             ['page1.png', 'page2.png', 'page3.png', 'page4.png', 'page5.png'],
             [900, 1100, 800, 1000, 950])
    make_cbz(os.path.join(test_dir, 'Stored_Vol2.cbz'), test_dir,
             ['Vol2/ch01/p1.png', 'Vol2/ch01/p2.png', 'Vol2/ch01/p3.png'],
             [1000, 1000, 1000], compression=zipfile.ZIP_STORED)
    make_cbz(os.path.join(test_dir, '中文条目.cbz'), test_dir,
             ['第1页.png', '第2页.png', '第3页.png'], [900, 900, 900], junk=True)
    with open(os.path.join(test_dir, 'broken.cbz'), 'wb') as f:
        f.write(b'this is not a zip archive at all' * 10)
    with zipfile.ZipFile(os.path.join(test_dir, 'noimages.cbz'), 'w') as z:
        z.writestr('readme.txt', 'no images here')
    enc_path = os.path.join(test_dir, 'encrypted.cbz')
    make_cbz(enc_path, test_dir, ['page1.png'], [900], compression=zipfile.ZIP_STORED)
    # 仅置位加密标志位（通用位 bit0），模拟加密压缩包被拒绝的场景。
    data = bytearray(open(enc_path, 'rb').read())
    for sig, flag_offset in [(b'PK\x03\x04', 6), (b'PK\x01\x02', 8)]:
        pos = 0
        while True:
            idx = data.find(sig, pos)
            if idx < 0:
                break
            data[idx + flag_offset] |= 1
            pos = idx + 4
    open(enc_path, 'wb').write(data)

    with open(os.path.join(test_dir, 'bbb.srt'), 'w', encoding='utf-8') as f:
        f.write('1\n00:00:00,500 --> 00:00:04,000\n默认字幕：大雄兔的天空冒险\n\n'
                '2\n00:00:04,500 --> 00:00:09,000\nDefault subtitle: Big Buck Bunny\n\n'
                '3\n00:00:10,000 --> 00:00:16,000\n第三句：森林里的朋友们\n')
    with open(os.path.join(test_dir, 'bbb.zh.srt'), 'wb') as f:
        f.write(('1\n00:00:00,500 --> 00:00:04,000\n简体中文：大雄兔的天空冒险\n\n'
                 '2\n00:00:04,500 --> 00:00:09,000\n简体中文：一只温柔的兔子\n').encode('gb18030'))
    with open(os.path.join(test_dir, 'bbb.ja.srt'), 'wb') as f:
        f.write(('1\n00:00:00,500 --> 00:00:04,000\n日本語：大雄兎の冒険\n\n'
                 '2\n00:00:04,500 --> 00:00:09,000\n日本語：やさしいうさぎ\n').encode('utf-16'))
    with open(os.path.join(test_dir, 'bbb.en.vtt'), 'w', encoding='utf-8') as f:
        f.write('WEBVTT\n\n00:00.500 --> 00:04.000\nEnglish: Big Buck Bunny adventure\n\n'
                '00:04.500 --> 00:09.000\nEnglish: A gentle rabbit\n')
    with open(os.path.join(test_dir, 'bbb.ass'), 'w', encoding='utf-8') as f:
        f.write('[Script Info]\nScriptType: v4.00+\nPlayResX: 640\nPlayResY: 360\n\n'
                '[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, '
                'OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, '
                'Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n'
                'Style: Default,Noto Sans SC,22,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,'
                '0,0,0,0,100,100,0,0,1,1,0,2,10,10,10,1\n\n'
                '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n'
                'Dialogue: 0,0:00:00.50,0:00:04.00,Default,,0,0,0,,{\\fad(150,150)}ASS 字幕：大雄兔\n'
                'Dialogue: 0,0:00:04.50,0:00:09.00,Default,,0,0,0,,ASS subtitle: Big Buck Bunny\n')
    with open(os.path.join(test_dir, 'bbb.ttml'), 'w', encoding='utf-8') as f:
        f.write('<?xml version="1.0" encoding="utf-8"?>\n'
                '<tt xmlns="http://www.w3.org/ns/ttml"><body><div>\n'
                '<p begin="0.5s" end="4s">TTML 字幕：大雄兔的天空冒险</p>\n'
                '<p begin="4.5s" end="9s">TTML subtitle: Big Buck Bunny</p>\n'
                '</div></body></tt>\n')
    with open(os.path.join(test_dir, 'bbb.en.ttml'), 'w', encoding='utf-8') as f:
        f.write('<?xml version="1.0" encoding="utf-8"?>\n'
                '<tt xmlns="http://www.w3.org/ns/ttml"><body><div>\n'
                '<p begin="0.5s" end="4s">TTML English: Big Buck Bunny</p>\n'
                '</div></body></tt>\n')
    with open(os.path.join(test_dir, 'broken.mp4'), 'wb') as f:
        f.write(b'not a real video file' * 200)

    for name in ['bbb.mp4', 'bbb.webm', 'bbb.mkv']:
        src = os.path.join(out, name)
        if os.path.isfile(src):
            shutil.copy(src, test_dir)
            shutil.copy(src, share_dir)
            shutil.copy(src, os.path.join(share_dir, 'Anime', '2026'))

    share_files = [
        (os.path.join(test_dir, 'bbb.srt'), os.path.join(share_dir, 'Anime', '2026', 'bbb.srt')),
        (os.path.join(test_dir, '中文条目.cbz'), os.path.join(share_dir, '中文条目.cbz')),
        (os.path.join(test_dir, '冒险漫画-第01卷.cbz'), os.path.join(share_dir, 'Anime', '2026', '冒险漫画-第01卷.cbz')),
        (os.path.join(test_dir, '中文条目.cbz'), os.path.join(share_dir, 'Anime', '2026', '中文条目.cbz')),
    ]
    for src, dst in share_files:
        shutil.copy(src, dst)
    print(f'fixtures generated under {out}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Generate XMediaViewer E2E fixtures')
    parser.add_argument('--out', default='/tmp/xmv-fixtures', help='输出目录（默认 /tmp/xmv-fixtures）')
    args = parser.parse_args()
    make_fixtures(os.path.abspath(args.out))
