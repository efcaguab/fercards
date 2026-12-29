// Makes a zip file: { name: text }. It leaves out what the app doesn't look at, such as checksums.
const bytes = (...fields) => Buffer.concat(fields.map(([size, value]) => { const b = Buffer.alloc(size); b.writeUIntLE(value, 0, Math.min(size, 6)); return b; }));

export function zip(files) {
  const parts = [], list = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const title = Buffer.from(name), body = Buffer.from(text), sizes = [[4, body.length], [4, body.length], [2, title.length], [2, 0]];
    const head = bytes([4, 0x04034b50], [2, 20], [6, 0], [6, 0], ...sizes);
    parts.push(head, title, body);
    list.push(bytes([4, 0x02014b50], [4, 20], [6, 0], [6, 0], ...sizes, [6, 0], [4, 0], [4, at]), title);
    at += head.length + title.length + body.length;
  }
  const end = Buffer.concat(list), n = Object.keys(files).length;
  return Buffer.concat([...parts, end, bytes([4, 0x06054b50], [4, 0], [2, n], [2, n], [4, end.length], [4, at], [2, 0])]);
}
