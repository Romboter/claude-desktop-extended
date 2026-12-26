// zip() copied from claude-desktop-extended-themes/scripts/build.js.
const zlib = require("zlib");

// Node has no zip writer. Every entry gets the same date (1980-01-01) and mode (0644).
function zip(files) { // [[name, Buffer]]
  const out = [], central = [];
  let offset = 0;
  for (const [name, data] of files) {
    const nameBytes = Buffer.from(name), packed = zlib.deflateRawSync(data);
    const common = Buffer.alloc(26); // fields that the local and the central header share
    common.writeUInt16LE(20, 0); // version needed
    common.writeUInt16LE(nameBytes.length === name.length ? 0 : 0x800, 2); // UTF-8 name
    common.writeUInt16LE(8, 4); // deflate
    common.writeUInt16LE(0x21, 8); // date; the time stays 0
    common.writeUInt32LE(zlib.crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(nameBytes.length, 22);
    const local = Buffer.alloc(4), entry = Buffer.alloc(6), tail = Buffer.alloc(14);
    local.writeUInt32LE(0x04034b50);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(0x0314, 4); // made by: Unix, so the mode below counts
    tail.writeUInt32LE(0o100644 * 0x10000, 6);
    tail.writeUInt32LE(offset, 10);
    out.push(local, common, nameBytes, packed);
    central.push(entry, common, tail, nameBytes);
    offset += 30 + nameBytes.length + packed.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...out, dir, end]);
}

module.exports = { zip };
