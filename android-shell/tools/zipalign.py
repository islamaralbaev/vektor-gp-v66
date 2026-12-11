"""Minimal zipalign: rewrites an APK so every STORED entry's data starts on a 4-byte boundary (via the local header's
extra field). Usage: python3 zipalign.py in.apk out.apk"""
import struct, sys, zipfile
src, dst = sys.argv[1], sys.argv[2]
zin = zipfile.ZipFile(src)
raw = open(src, 'rb').read()
out = bytearray(); central = bytearray(); n = 0
for info in zin.infolist():
    h = info.header_offset
    sig, ver, flag, comp, mtime, mdate, crc, csize, usize, nlen, elen = struct.unpack('<IHHHHHIIIHH', raw[h:h + 30])
    name = raw[h + 30:h + 30 + nlen]
    csize, usize, crc = info.compress_size, info.file_size, info.CRC
    data = raw[h + 30 + nlen + elen:h + 30 + nlen + elen + csize]
    off = len(out)
    extra = b''
    if comp == 0:
        pad = (-(off + 30 + nlen)) % 4
        extra = b'\x00' * pad
    out += struct.pack('<IHHHHHIIIHH', sig, ver, flag & ~0x08, comp, mtime, mdate, crc, csize, usize, nlen, len(extra)) + name + extra + data
    central += struct.pack('<IHHHHHHIIIHHHHHII', 0x02014b50, info.create_version | (info.create_system << 8), ver, flag & ~0x08, comp, mtime, mdate,
                           crc, csize, usize, nlen, 0, 0, 0, 0, info.external_attr, off) + name
    n += 1
cd = len(out)
out += central + struct.pack('<IHHHHIIH', 0x06054b50, 0, 0, n, n, len(central), cd, 0)
open(dst, 'wb').write(out)
