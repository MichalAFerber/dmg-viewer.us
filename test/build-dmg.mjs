// Builds disk images for the tests from nothing: a program, an app, an HFS+ disk, and the
// image around it, signed the way codesign does it. The keys are made on the spot, and so is
// the "Apple" that vouches for them. Every step takes options that make it wrong on purpose.
import crypto from "node:crypto";
import { writeFileSync } from "node:fs";
import zlib from "node:zlib";
import { HASH, NULL, alg, der, hash, int, oct, oid, seq, set } from "./der.mjs";

const cat = (...p) => Buffer.concat(p.map((x) => Buffer.from(x)));
export const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4)); return b; };
export const le32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32LE(x >>> 0, i * 4)); return b; };
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const u64 = (n) => u32(Math.floor(n / 4294967296), n % 4294967296);
const le64 = (n) => le32(n % 4294967296, Math.floor(n / 4294967296));

// ---------- Settings (property lists) ----------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
export const data = (b) => ({ raw: `<data>${Buffer.from(b).toString("base64")}</data>` });
const value = (x) => x && x.raw ? x.raw : typeof x === "string" ? `<string>${esc(x)}</string>` : typeof x === "boolean" ? `<${x}/>` : typeof x === "number" ? `<integer>${x}</integer>`
  : Array.isArray(x) ? `<array>${x.map(value).join("")}</array>` : `<dict>${Object.entries(x).map(([k, v]) => `<key>${esc(k)}</key>${value(v)}`).join("")}</dict>`;
export const plist = (x) => Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${value(x)}\n</plist>\n`);

// ---------- A maker of certificates ----------
const text = (s) => der(0x0c, Buffer.from(s)), box = (id, body, critical) => seq(oid(id), ...(critical ? [der(1, [255])] : []), oct(body));
const naming = (parts) => seq(...parts.map(([id, s]) => set(seq(oid(id), text(s)))));
let serial = 100;
export const CA = box("2.5.29.19", seq(der(1, [255])), true), FOR_CODE = box("2.5.29.37", seq(oid("1.3.6.1.5.5.7.3.3")), true), NOT_CA = box("2.5.29.19", seq(), true);
const mark = (id) => box(id, NULL);
export function cert(names, by, { type = "rsa", more = [] } = {}) {
  const { privateKey: key, publicKey } = type === "rsa" ? crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }) : crypto.generateKeyPairSync("ec", { namedCurve: type });
  const me = { key, type, spki: publicKey.export({ type: "spki", format: "der" }), subject: naming(names), serial: int(++serial) }, up = by || me;
  const how = up.type === "rsa" ? alg("1.2.840.113549.1.1.11") : seq(oid("1.2.840.10045.4.3.2"));
  const time = (y) => der(0x17, Buffer.from(y + "0101000000Z")), tbs = seq(der(0xa0, int(2)), me.serial, how, up.subject, seq(time("26"), time("46")), me.subject, me.spki, ...(more.length ? [der(0xa3, seq(...more))] : []));
  return { ...me, issuer: up.subject, cert: seq(tbs, how, der(3, cat([0], crypto.sign("sha256", tbs, up.key)))) };
}
const CN = "2.5.4.3", OU = "2.5.4.11";
export const developer = (name, team, by, more = [mark("1.2.840.113635.100.6.1.13"), FOR_CODE, NOT_CA]) => cert([["0.9.2342.19200300.100.1.1", team], [CN, `Developer ID Application: ${name} (${team})`], [OU, team], ["2.5.4.10", name]], by, { more });
// Our own stand-in for Apple: two roots, and what each one makes.
export function apple() {
  const root = cert([[CN, "Test Root"]], null, { more: [CA] }), mid = cert([[CN, "Test Developer ID"]], root, { more: [CA, mark("1.2.840.113635.100.6.2.6")] });
  const top = cert([[CN, "Test Root 3"]], null, { type: "P-384", more: [CA] }), sys = cert([[CN, "Test Tickets"]], top, { type: "P-256", more: [CA] }), clerk = cert([[CN, "Test Ticket Signing"]], sys, { type: "P-256", more: [NOT_CA, mark("1.2.840.113635.100.6.1.30")] });
  return { root, mid, top, sys, clerk, ROOTS: { signing: root.spki.toString("base64"), ticket: top.spki.toString("base64") } };
}

// ---------- A code signature ----------
const blob = (magic, body) => cat(u32(magic, body.length + 8), body);
// Entitlements in their second form.
export const owned = (x) => typeof x === "boolean" ? der(1, [x ? 255 : 0]) : typeof x === "number" ? int(x) : typeof x === "string" ? text(x) : Array.isArray(x) ? seq(...x.map(owned))
  : der(0xb0, ...Object.keys(x).sort().map((k) => seq(text(k), owned(x[k]))));
export const entitlementsDer = (x) => blob(0xfade7172, der(0x70, int(1), owned(x)));
export const entitlementsXml = (x) => blob(0xfade7171, plist(x));
export function codeDirectory({ id = "com.example.test", team = "", h = "sha256", page = 12, limit, code, special = {}, flags = 0, version = 0x20400 }) {
  const size = h === "sha1" ? 20 : 32, top = Math.max(0, ...Object.keys(special).map(Number)), head = 88;
  const words = cat(Buffer.from(id + "\0"), team ? Buffer.from(team + "\0") : ""), slots = [];
  for (let i = top; i >= 1; i--) slots.push(special[i] ? hash(h, special[i]) : Buffer.alloc(size));
  const at = head + words.length + slots.length * size, b = cat(Buffer.alloc(head), words, ...slots, ...code.map((x) => hash(h, x)));
  [0xfade0c02, b.length, version, flags, at, head, top, code.length, limit].forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4));
  b[36] = size; b[37] = h === "sha1" ? 1 : 2; b[39] = page;
  b.writeUInt32BE(team ? head + id.length + 1 : 0, 48);
  return b;
}
export function superblob(parts, { tail = 0 } = {}) {
  let at = 12 + parts.length * 8;
  const index = parts.map(([slot, b]) => { const r = u32(slot, at); at += b.length; return r; });
  return cat(u32(0xfade0cc0, at, parts.length), ...index, ...parts.map((p) => p[1]), Buffer.alloc(tail));
}
// The envelope with the maker's name in it. Apple's tool leaves out the lengths of the outer
// parts (`open`), so this does too.
const open = (tag, ...parts) => cat([tag, 0x80], ...parts, [0, 0]);
export function cms(who, books, { bag = [], list = books, h = "sha256", attrs = true, sign = who.key } = {}) {
  const cd = books[0], cut = (b) => hash(b[37] === 1 ? "sha1" : "sha256", b).subarray(0, 20);
  const said = [seq(oid("1.2.840.113549.1.9.3"), set(oid("1.2.840.113549.1.7.1"))), seq(oid("1.2.840.113549.1.9.4"), set(oct(hash(h, cd)))),
    ...(list ? [seq(oid("1.2.840.113635.100.9.1"), set(oct(plist({ cdhashes: list.map((b) => data(cut(b))) }))))] : [])];
  const sig = crypto.sign(h, attrs ? set(...said) : cd, sign);
  const signer = seq(int(1), seq(who.issuer, who.serial), alg(HASH[h]), ...(attrs ? [der(0xa0, ...said)] : []), alg(h === "sha256" && attrs ? "1.2.840.113549.1.1.11" : "1.2.840.113549.1.1.1"), oct(sig));
  return open(0x30, oid("1.2.840.113549.1.7.2"), open(0xa0, open(0x30, int(1), set(alg(HASH[h])), open(0x30, oid("1.2.840.113549.1.7.1")), der(0xa0, who.cert, ...bag.map((c) => c.cert)), set(signer))));
}
const pages = (b, page) => { const out = []; for (let i = 0; i < b.length; i += 1 << page) out.push(b.subarray(i, i + (1 << page))); return out; };
const REQUIRED = u32(0xfade0c01, 12, 0);
// Signs what comes before the signature. `special` holds the parts beside it, by number.
export function seal(code, { who = null, bag, id, team = who ? who.team : "", hashes = ["sha256"], own = null, special = {}, page = 12, flags = who ? 0x10000 : 2, xml = own && entitlementsXml(own), second = own && entitlementsDer(own), blobs = [], cms: how, tail, books: fix = (x) => x } = {}) {
  const beside = { 2: REQUIRED, ...(xml ? { 5: xml } : {}), ...(second ? { 7: second } : {}), ...special }, cut = page ? pages(code, page) : [code];
  const books = fix(hashes.map((h) => codeDirectory({ id, team, h, page, limit: code.length, code: cut, special: beside, flags })));
  const parts = [[0, books[0]], [2, REQUIRED], ...(xml ? [[5, xml]] : []), ...(second ? [[7, second]] : []), ...books.slice(1).map((b, i) => [0x1000 + i, b]),
    [0x10000, blob(0xfade0b01, who ? cms(who, books, { bag, ...how }) : "")], ...blobs];
  return Object.assign(superblob(parts, { tail }), { books });
}

// ---------- A program ----------
export const INTEL = 0x01000007, SILICON = 0x0100000c;
const command = (type, body) => cat(le32(type, body.length + 8), body);
const segment = (name, from, size) => { const b = Buffer.alloc(64); b.write(name); le64(from).copy(b, 32); le64(size).copy(b, 40); return command(0x19, b); };
const dots = (v) => { const [a, b = 0, c = 0] = v.split(".").map(Number); return a * 65536 + b * 256 + c; };
// One program for one kind of Mac. `sign` is the options for seal(), or null for none.
export function program({ cpu = INTEL, sub = 3, min = "10.13", type = 2, wrong = 0, old = false, platform = 1, commands = [], length = 9000, sign = {}, after = "" } = {}) {
  const least = min ? [old ? command(0x24, le32(dots(min), dots(min))) : command(0x32, le32(platform, dots(min), dots(min), 0))] : [];
  const build = (room) => {
    const list = [segment("__TEXT", 0, length), segment("__LINKEDIT", length, room), ...least, ...commands, ...(sign ? [command(0x1d, le32(length, room))] : [])], size = list.reduce((n, c) => n + c.length, 0);
    const b = cat(le32(0xfeedfacf, cpu, sub, type, list.length, size, 0, 0), ...list);
    return cat(b, Buffer.from(Array.from({ length: length - b.length }, (_, i) => i * 7 & 255)));
  };
  if (!sign) return build(0);
  const room = seal(build(0), sign).length + wrong, code = build(room), s = seal(code, sign);
  return Object.assign(cat(code, s, after), { books: s.books });
}
export function fat(slices, { gap = 0, many = slices.length, order = slices, tail = "" } = {}) {
  let at = 16384;
  const rows = order.map((s) => { const r = [s.readUInt32LE(4), s.readUInt32LE(8), at, s.length, 14]; at = Math.ceil((at + s.length) / 16384) * 16384; return [s, r]; });
  const b = Buffer.alloc(rows.at(-1)[1][2] + rows.at(-1)[0].length);
  u32(0xcafebabe, many, ...rows.flatMap((r) => r[1])).copy(b);
  for (const [s, r] of rows) s.copy(b, r[2]);
  if (gap) b[rows[0][1][2] + rows[0][0].length] = gap;
  return cat(b, tail);
}

// ---------- An app ----------
export const INFO = { CFBundleExecutable: "Test App", CFBundleIdentifier: "com.example.test", CFBundleName: "Test App", CFBundleShortVersionString: "4.5.6", CFBundlePackageType: "APPL", LSMinimumSystemVersion: "10.13", NSCameraUsageDescription: "To test the camera." };
export const OWN = { "com.apple.security.app-sandbox": true, "com.apple.security.device.camera": true, "com.apple.security.files.user-selected.read-only": true, "com.example.list": ["one", "two"], "com.example.number": 7 };
export const LIST = plist({ files: {}, files2: {} });
export function app({ info = plist(INFO), who = null, bag, own = OWN, name = "Test App", sign = {}, slices = [{}, { cpu: SILICON, sub: 0, min: "11.0" }], main, ticket, more = {}, inside = {} } = {}) {
  const how = sign && { who, bag, own, id: "com.example.test", special: { 1: info, 3: LIST }, ...sign }, built = slices.map((s) => program({ sign: how, ...s }));
  main = main || (built.length > 1 ? fat(built) : built[0]);
  return { Contents: { "Info.plist": info, MacOS: { [name]: main }, _CodeSignature: { CodeResources: LIST }, Resources: { "words.txt": Buffer.from("words") }, ...(ticket ? { CodeResources: ticket } : {}), ...inside }, ...more };
}
export const books = (a, name = "Test App") => { const m = a.Contents.MacOS[name], out = []; for (let i = m.indexOf(u32(0xfade0c02)); i >= 0; i = m.indexOf(u32(0xfade0c02), i + 4)) out.push(m.subarray(i, i + m.readUInt32BE(i + 4))); return out; };

// ---------- Apple's ticket ----------
export function ticket(by, list, { chain = [by.clerk, by.sys], count = list.length, version = 1, key = chain[0].key, extra = "" } = {}) {
  const certs = seq(...chain.map((c) => c.cert)), rows = list.map((b) => cat([b[37] === 1 ? 1 : 2], hash(b[37] === 1 ? "sha1" : "sha256", b).subarray(0, 20)));
  const body = cat(Buffer.from("g8tk"), [2, 0, 20, 0], le32(count, 0, 1798000000, 0), ...rows, extra), all = cat(Buffer.from("s8ch"), le32(version, certs.length, body.length), certs, body);
  return cat(all, crypto.sign("sha256", all, key));
}

// ---------- An HFS+ disk ----------
// A tree is { name: bytes | tree | { link } | { record } }. `record` changes the 248 bytes of a
// file, and `like` gives two names to one file by number.
const UNIT = 4096, NODE = 4096;
const wide = (s) => Buffer.from(s, "utf16le").swap16();
const fold = (s) => s.toLowerCase();
function node(kind, height, records, next = 0, prev = 0) {
  const b = Buffer.alloc(NODE); let at = 14;
  b.writeUInt32BE(next, 0); b.writeUInt32BE(prev, 4); b.writeInt8(kind, 8); b[9] = height; b.writeUInt16BE(records.length, 10);
  records.forEach((r, i) => { b.writeUInt16BE(at, NODE - 2 - i * 2); Buffer.from(r).copy(b, at); at += r.length; });
  b.writeUInt16BE(at, NODE - 2 - records.length * 2);
  if (at > NODE - 2 - records.length * 2) throw new Error("too much in one node");
  return b;
}
function btree(records, { compare = 0xcf, longest = 516, perLeaf = 6 } = {}) {
  const nodes = [null], leaves = [];
  let depth = 0, level = [];
  for (let i = 0; i < records.length; i += perLeaf) leaves.push(records.slice(i, i + perLeaf));
  leaves.forEach((l, i) => { level.push([l[0].key, nodes.length]); nodes.push(node(-1, 1, l.map((r) => cat(r.key, r.data)), i < leaves.length - 1 ? nodes.length + 1 : 0, i ? nodes.length - 1 : 0)); });
  if (leaves.length) depth = 1;
  while (level.length > 1) {
    const up = []; depth++;
    for (let i = 0; i < level.length; i += 8) { up.push([level[i][0], nodes.length]); nodes.push(node(0, depth, level.slice(i, i + 8).map(([k, n]) => cat(k, u32(n))))); }
    level = up;
  }
  const h = Buffer.alloc(106);
  h.writeUInt16BE(depth, 0); h.writeUInt32BE(level.length ? level[0][1] : 0, 2); h.writeUInt32BE(records.length, 6); h.writeUInt32BE(leaves.length ? 1 : 0, 10); h.writeUInt32BE(leaves.length, 14);
  h.writeUInt16BE(NODE, 18); h.writeUInt16BE(longest, 20); h.writeUInt32BE(nodes.length, 22); h[37] = compare; h.writeUInt32BE(6, 38);
  const bits = Buffer.alloc(NODE - 14 - 106 - 128 - 8);
  for (let i = 0; i < nodes.length; i++) bits[i >> 3] |= 128 >> (i & 7);
  nodes[0] = node(1, 0, [h, Buffer.alloc(128), bits]);
  return cat(...nodes);
}
export function hfs(tree, { name = "Test", x = false, edit = (r) => r, header = (h) => h, blocks = 0, nodes = (b) => b, scatter = null } = {}) {
  const records = [], files = []; let id = 16, count = [0, 0];
  const key = (parent, n) => { const w = wide(n), b = cat(u32(parent), u16(w.length / 2), w); return cat(u16(b.length), b); };
  const put = (parent, n, body) => records.push({ parent, name: n, key: key(parent, n), data: body });
  const thread = (kind, me, parent, n) => { const w = wide(n), b = cat(u16(kind), u16(0), u32(parent), u16(w.length / 2), w); put(me, "", b); };
  const folder = (parent, n, t, me) => {
    const b = Buffer.alloc(88), list = Object.entries(t);
    b.writeUInt16BE(1, 0); b.writeUInt32BE(list.length, 4); b.writeUInt32BE(me, 8); b.writeUInt16BE(0o40755, 42);
    put(parent, n, b); thread(3, me, parent, n); count[1]++;
    for (const [k, v] of list) {
      const own = id++;
      if (Buffer.isBuffer(v) || v.link != null || v.record) file(me, k, v, own); else folder(me, k, v, own);
    }
  };
  const file = (parent, n, v, me) => {
    const b = Buffer.alloc(248), body = Buffer.isBuffer(v) ? v : Buffer.from(v.link || v.body || "");
    b.writeUInt16BE(2, 0); b.writeUInt16BE(2, 2); b.writeUInt32BE(me, 8); b.writeUInt16BE(v.link != null ? 0o120755 : 0o100755, 42);
    if (v.link != null) b.write("slnkrhap", 48, "latin1");
    if (v.record) v.record(b);
    put(parent, n, b); thread(4, b.readUInt32BE(8), parent, n); files.push([b, body]); count[0]++;
  };
  folder(1, name, tree, 2);
  let at = 3;                                                        // 0: header, 1: map of blocks, 2: spare
  const place = (b, record, offset) => { const n = Math.ceil(b.length / UNIT); u64(b.length).copy(record, offset); record.writeUInt32BE(n, offset + 12); if (n) { record.writeUInt32BE(at, offset + 16); record.writeUInt32BE(n, offset + 20); } const from = at; at += n; return [from, b]; };
  // With `scatter`, a file is in blocks that don't touch. A record has room for eight runs, and the
  // rest go in a tree of their own, which `scatter` can change.
  const rest = [], apart = (b, record, id) => {
    const cut = pages(b, 12), runs = cut.map((u) => { const from = at; at += 2; return [from, u]; });
    u64(b.length).copy(record, 88); record.writeUInt32BE(runs.length, 100);
    runs.forEach(([from], i) => { if (i < 8) u32(from, 1).copy(record, 104 + i * 8); });
    for (let i = 8; i < runs.length; i += 8) rest.push({ key: cat(u16(10), [0, 0], u32(id, i)), data: cat(...runs.slice(i, i + 8).map(([from]) => u32(from, 1)), Buffer.alloc(64)).subarray(0, 64) });
    return runs;
  };
  const out = files.flatMap(([r, b]) => scatter && b.length ? apart(b, r, r.readUInt32BE(8)) : [place(b, r, 88)]);
  const order = (a, b) => a.parent - b.parent || (x ? (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) : (fold(a.name) < fold(b.name) ? -1 : fold(a.name) > fold(b.name) ? 1 : 0));
  const h = Buffer.alloc(512);
  out.push(place(btree(scatter ? scatter(rest) : [], { longest: 10 }), h, 192), place(nodes(btree(edit(records.sort(order)), { compare: x ? 0xbc : 0xcf })), h, 272));
  const total = Math.max(at + 2, blocks, 32), used = at;
  h.writeUInt16BE(x ? 0x4858 : 0x482b, 0); h.writeUInt16BE(x ? 5 : 4, 2); h.writeUInt32BE(0x100, 4); h.write("10.0", 8); h.writeUInt32BE(count[0], 32); h.writeUInt32BE(count[1] - 1, 36);
  h.writeUInt32BE(UNIT, 40); h.writeUInt32BE(total, 44); h.writeUInt32BE(total - used - 1, 48); h.writeUInt32BE(at, 52); h.writeUInt32BE(65536, 56); h.writeUInt32BE(65536, 60); h.writeUInt32BE(id, 64); h.writeUInt32BE(1, 68); h.writeUInt32BE(1, 76);
  const map = Buffer.alloc(UNIT);
  for (let i = 0; i < used; i++) map[i >> 3] |= 128 >> (i & 7);
  map[total - 1 >> 3] |= 128 >> (total - 1 & 7);
  u64(UNIT).copy(h, 112); h.writeUInt32BE(1, 124); h.writeUInt32BE(1, 128); h.writeUInt32BE(1, 132);
  const disk = Buffer.alloc(total * UNIT);
  map.copy(disk, UNIT); for (const [from, b] of out) b.copy(disk, from * UNIT);
  const head = header(h, disk) || h;
  head.copy(disk, 1024); head.copy(disk, disk.length - 1024);
  return disk;
}

// ---------- The disk around it ----------
const HFS = Buffer.from("005346480000aa11aa1100306543ecac", "hex");
export const APFS = Buffer.from("ef57347c0000aa11aa1100306543ecac", "hex");
export function gpt(parts, { edit = (t) => t, second = (t) => t } = {}) {
  const from = 40, rows = Buffer.alloc(16384); let at = from;
  const places = parts.map((p, i) => { const n = p.disk.length / 512, r = Buffer.alloc(128); (p.kind || HFS).copy(r); r.fill(i + 1, 16, 32); le64(at).copy(r, 32); le64(at + n - 1).copy(r, 40); Buffer.from("disk image", "utf16le").copy(r, 56); r.copy(rows, i * 128); const x = at; at += n; return x; });
  const last = Math.max(at, 200) + 33 - 1, disk = Buffer.alloc((last + 1) * 512), head = (me, other, table, t) => {
    const h = Buffer.alloc(512);
    h.write("EFI PART"); le32(65536, 92, 0, 0).copy(h, 8); le64(me).copy(h, 24); le64(other).copy(h, 32); le64(34).copy(h, 40); le64(last - 33).copy(h, 48); h.fill(9, 56, 72); le64(table).copy(h, 72); le32(128, 128, zlib.crc32(t)).copy(h, 80);
    le32(zlib.crc32(h.subarray(0, 92))).copy(h, 16);
    return h;
  };
  const one = edit(Buffer.from(rows)), two = second(Buffer.from(one));
  disk[450] = 0xee; le32(1, last).copy(disk, 454); disk[510] = 0x55; disk[511] = 0xaa;
  head(1, last, 2, one).copy(disk, 512); one.copy(disk, 1024); two.copy(disk, (last - 32) * 512); head(last, 1, last - 32, two).copy(disk, last * 512);
  parts.forEach((p, i) => p.disk.copy(disk, places[i] * 512));
  return disk;
}
const APPLE_MAP = (count, start, n, name, kind, unit) => { const b = Buffer.alloc(unit); b.write("PM"); u32(count, start, n).copy(b, 4); b.write(name, 16); b.write(kind, 48); u32(0, n).copy(b, 80); return b; };
export function apm(parts, { unit = 512, second = null } = {}) {
  const from = 64, disk = Buffer.alloc(from * 512 + parts.reduce((n, p) => n + p.disk.length, 0)); let at = from;
  disk.write("ER"); disk.writeUInt16BE(unit, 2); disk.writeUInt32BE(disk.length / unit, 4);
  const put = (size, places) => [["Apple", "Apple_partition_map", 1, 63], ...parts.map((p, i) => ["disk image", p.name || "Apple_HFS", places[i], p.disk.length / 512])].forEach(([n, k, s, c], i, l) => APPLE_MAP(l.length, i ? s * 512 / size : 1, i ? c * 512 / size : 15, n, k, 512).copy(disk, size * (i + 1)));
  const places = parts.map((p) => { const x = at; p.disk.copy(disk, x * 512); at += p.disk.length / 512; return x; });
  if (unit === 2048) put(2048, second || places);
  put(512, places);
  return disk;
}

// ---------- The image ----------
const ADC = (b) => { const out = []; for (let i = 0; i < b.length; i += 128) { const p = b.subarray(i, i + 128); out.push(Buffer.from([0x80 | p.length - 1]), p); } return cat(...out); };
const PACK = { raw: [1, (b) => b], zlib: [0x80000005, (b) => zlib.deflateSync(b)], adc: [0x80000004, ADC], zero: [0, () => Buffer.alloc(0)], skip: [2, () => Buffer.alloc(0)] };
// Cuts the disk into pieces of 256 sectors, and packs each. `sign` signs the image itself.
export function dmg(disk, { how = "zlib", table = (t) => t, koly = (k) => k, blkx = (l) => l, sign = null, stapled = null, between = "", step = 256 } = {}) {
  const STEP = step * 512, body = []; let at = 0, rows = [];
  for (let i = 0; i < disk.length; i += STEP) {
    const b = disk.subarray(i, i + STEP), [kind, pack] = PACK[b.some(Boolean) ? how : "zero"], p = pack(b);
    rows.push([kind, 0, i / 512, b.length / 512, kind === 0 ? 0 : at, p.length]); body.push(p); at += p.length;
  }
  rows.push([0xffffffff, 0, disk.length / 512, 0, at, 0]);
  rows = table(rows);
  const mish = (first, n, list) => cat(Buffer.from("mish"), u32(1), u64(first), u64(n), u64(0), u32(0, 0), Buffer.alloc(24), u32(2, 32), Buffer.alloc(128), u32(list.length), ...list.map((r) => cat(u32(r[0], r[1]), u64(r[2]), u64(r[3]), u64(r[4]), u64(r[5]))));
  const list = blkx([{ Attributes: "0x0050", CFName: "whole disk", Data: data(mish(0, disk.length / 512, rows)), ID: "0", Name: "whole disk" }], mish, rows);
  const xml = plist({ "resource-fork": { blkx: list } }), front = cat(...body, xml, between);
  const end = (size) => {
    const k = Buffer.alloc(512);
    k.write("koly"); u32(4, 512, 1).copy(k, 4); u64(at).copy(k, 32); u32(1, 1).copy(k, 56); k.fill(5, 64, 80); u32(2, 32).copy(k, 80); u64(at).copy(k, 216); u64(xml.length).copy(k, 224); if (size) { u64(front.length).copy(k, 296); u64(size).copy(k, 304); }
    u32(2, 32).copy(k, 352); u32(1).copy(k, 488); u64(disk.length / 512).copy(k, 492);
    return koly(k) || k;
  };
  if (!sign && !stapled) return cat(front, end(0));
  // The last 512 bytes are signed too, but not the length of the signature, which comes later.
  const make = (staple) => {
    if (!sign) return superblob([[0x10002, blob(0xfade0b01, staple)]]);
    const k = end(1); k.fill(0, 304, 312);
    return seal(front, { page: 0, flags: sign.who ? 0 : 2, id: "Test", ...sign, special: { 6: k }, blobs: staple ? [[0x10002, blob(0xfade0b01, staple)]] : [] });
  };
  const s = make(typeof stapled === "function" ? stapled(make(null).books) : stapled);
  return Object.assign(cat(front, s, end(s.length)), { sealAt: front.length, books: s.books });
}

// ---------- Changing an image that macOS made ----------
// Its pieces: [how each is packed, the packed bytes, the size].
export function pieces(b) {
  const k = b.subarray(b.length - 512), xml = b.subarray(Number(k.readBigUInt64BE(216))).toString("latin1"), out = [];
  for (const [, t] of xml.slice(xml.indexOf("<key>blkx</key>"), xml.indexOf("<key>plst</key>")).matchAll(/<data>([^<]*)<\/data>/g)) {
    const m = Buffer.from(t, "base64");
    for (let p = 204; p < m.length; p += 40) if (m.readUInt32BE(p) < 0xfffffff0) { const at = Number(m.readBigUInt64BE(p + 24)); out.push([m.readUInt32BE(p), b.subarray(at, at + Number(m.readBigUInt64BE(p + 32))), Number(m.readBigUInt64BE(p + 16)) * 512]); }
  }
  return out;
}
// The disk inside an image packed with zlib.
export const unpack = (b) => cat(...pieces(b).map(([kind, u, n]) => kind === 0x80000005 ? zlib.inflateSync(u) : kind === 1 ? u : Buffer.alloc(n)));
// The records in a leaf of the tree of files: the number they belong to, their kind, and where
// the key and the value are.
export const records = (u) => Array.from({ length: u.readUInt32LE(36) }, (_, i) => {
  const toc = 56 + u.readUInt16LE(40), p = toc + i * 8, k = toc + u.readUInt16LE(42) + u.readUInt16LE(p), v = (u[32] & 1 ? UNIT - 40 : UNIT) - u.readUInt16LE(p + 4);
  return { id: u.readUInt32LE(k), kind: u[k + 7] >> 4, p, k, v, name: u[k + 7] >> 4 === 9 ? u.toString("utf8", k + 12, k + u.readUInt16LE(p + 2) - 1) : "" };
});
// The blocks of an APFS disk: where each kind is, and a new sum for one that was changed.
export function apfs(disk) {
  const at = (n) => disk.subarray(n * UNIT, n * UNIT + UNIT), all = [];
  const add = (u) => { let a = 0n, b = 0n; for (let i = 8; i < UNIT; i += 4) { a = (a + BigInt(u.readUInt32LE(i))) % 4294967295n; b = (b + a) % 4294967295n; } return [a, b]; };
  const sum = (u) => { const [a, b] = add(u), lo = 4294967295n - (a + b) % 4294967295n; return [lo, 4294967295n - (a + lo) % 4294967295n]; };
  const good = (u) => { const [lo, hi] = sum(u); return u.readUInt32LE(0) === Number(lo) && u.readUInt32LE(4) === Number(hi); };
  for (let n = 0; n < disk.length / UNIT; n++) { const u = at(n); if (u.some(Boolean) && good(u)) all.push({ n, u, id: Number(u.readBigUInt64LE(8)), time: Number(u.readBigUInt64LE(16)), kind: u.readUInt32LE(24), sub: u.readUInt32LE(28) }); }
  return { all, at, seal: (u) => { const [lo, hi] = sum(u); u.writeUInt32LE(Number(lo), 0); u.writeUInt32LE(Number(hi), 4); } };
}

// `node test/build-dmg.mjs` writes the sample that page-view.mjs opens. The settings hold the
// link that test looks for.
if (import.meta.main) {
  const info = plist({ ...INFO, NSCameraUsageDescription: "https://partner.example/deal?for=jane-roe" });
  writeFileSync(new URL("fixtures/page-view-sample.dmg", import.meta.url), dmg(hfs({ "Test App.app": app({ info }) })));
}

// ---------- Small files that ask for a lot ----------
// Settings of a few hundred bytes: a list that holds one list twice, which holds one twice, `deep` times.
export function shared(key, deep) {
  const parts = [cat([0xd1, 1, 2]), cat([0x5f, 0x10, key.length], key), ...Array.from({ length: deep }, (_, i) => cat([0xa2, 3 + i, 3 + i])), cat([9])], spots = [];
  let at = 8;
  for (const p of parts) { spots.push(u16(at)); at += p.length; }
  return cat("bplist00", ...parts, ...spots, [0, 0, 0, 0, 0, 0, 2, 1], u64(parts.length), u64(0), u64(at));
}
// `n` LZFSE blocks that each say they hold 40,000 letters, and unpack to nothing.
export function idle(n) {
  const b = Buffer.alloc(128), bits = [...["64", 19, "64", 19, "256", 63, "1024", 255]].flatMap((x) => typeof x === "string" ? (x - 24 << 4 | 15).toString(2).padStart(14, "0").split("").reverse() : Array(x * 2).fill("0"));
  b.write("bvx2"); b.writeBigUInt64LE(40000n | 7n << 60n, 8); b.writeBigUInt64LE(7n << 60n, 16); b.writeUInt32LE(128, 24);
  bits.forEach((x, i) => { if (x === "1") b[32 + (i >> 3)] |= 1 << (i & 7); });
  return cat(...Array(n).fill(b), "bvx$");
}
