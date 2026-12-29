// Images and apps that a Mac could read differently from this page. Each one starts as a signed
// app that reads as "unchanged," and then gets one trick. The answer must be a sentence,
// "couldn't check," or the same thing a Mac would find. Add each new trick here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APFS, INFO, INTEL, OWN, SILICON, app, apfs, apm, apple, codeDirectory, developer, dmg, entitlementsDer, entitlementsXml, fat, gpt, hfs, le32, plist, program, records, ticket, u32, unpack } from "./build-dmg.mjs";
import { calm, facts, sentence } from "./load.mjs";

const { DMGCORE } = globalThis;
const mac = (name) => readFileSync(new URL("fixtures/mac/" + name, import.meta.url));
const A = apple(), bag = [A.root, A.mid], who = developer("Example Maker", "ABCDE12345", A.mid), other = developer("Someone Else", "ZZZZZ99999", A.mid);
Object.assign(DMGCORE.ROOTS, A.ROOTS);
const signed = (o = {}) => app({ who, bag, ...o });
const good = signed(), evil = signed({ info: plist({ ...INFO, CFBundleName: "Evil" }), who: other });
const with_ = (more, a = good) => ({ ...a, Contents: { ...a.Contents, ...more } });
const image = (a, how, disk) => dmg(hfs({ "Test App.app": a }, disk), how);
const ODD = /^This disk image is damaged or built in an unusual way, so this page can’t read it\.$/, MANY = /^This disk image holds more than one disk\./;
// Every trick in the list must end as said. First, the same app with no trick must read well.
async function each(list, check) { for (const [what, b, want] of list) await check(b, want, what); }
const refused = async (b, want, what) => assert.match(await sentence(b), want || ODD, what);
const appRefused = async (b, want, what) => { const f = await facts(b); assert.equal(f.apps.length, 1, what); assert.match(f.apps[0].bad || "it was read", want || /^This app is damaged or built in an unusual way/, what); };
const says = async (b, want, what) => { const f = await facts(b); assert.equal(f.apps[0].bad, null, what); assert.equal((await DMGCORE.sign(f, f.apps[0])).state, want, what); };

test("with no trick, it reads well", async () => {
  assert.equal(await calm(image(good)), "unchanged");
  assert.equal(await calm(image(evil)), "unchanged");
  assert.equal(await calm(image(good, {}, { x: true })), "unchanged");
});

test("the image: where its pieces are", async () => {
  const h = hfs({ "Test App.app": good }, { blocks: 90 }), e = hfs({ "Test App.app": evil }), n = h.length / 512, set64 = (k, at, x) => { k.writeBigUInt64BE(BigInt(x), at); return k; };
  const step = (rows, i, f) => rows.map((r, k) => k === i ? f([...r]) : r), first = (rows) => rows.findIndex((r) => r[0] === 0x80000005);
  await each([
    ["the last block points at a second list", (() => {
      const one = dmg(h), two = dmg(e), k = one.subarray(one.length - 512), from = Number(k.readBigUInt64BE(216)), l = Buffer.from(two.subarray(0, two.length - 512));
      return Buffer.concat([one.subarray(0, -512), l, set64(Buffer.from(k), 216, one.length - 512 + from)]);
    })()],
    ["something hidden between the list and the end", dmg(h, { between: "x".repeat(600) })],
    ["zeros there, but too many", dmg(h, { between: Buffer.alloc(9000) })],
    ["two lists for the same sectors", dmg(h, { blkx: (l) => [l[0], { ...l[0], ID: "1" }] })],
    ["a list that starts late", dmg(h, { blkx: (l, mish, rows) => [{ ...l[0], Data: { raw: `<data>${mish(8, n, rows).toString("base64")}</data>` } }] })],
    ["a sector in two pieces", dmg(h, { table: (t) => step(t, 1, (r) => (r[2] -= 8, r)) })],
    ["a sector in none", dmg(h, { table: (t) => t.filter((r, i) => i !== 1) })],
    ["pieces out of order", dmg(h, { table: (t) => [t[1], t[0], ...t.slice(2)] })],
    ["a piece that's outside the packed data", dmg(h, { table: (t) => step(t, first(t), (r) => (r[4] = 1e9, r)) })],
    ["pieces after the last one", dmg(h, { table: (t) => [...t, t[0]] })],
    ["packed in a way nobody knows", dmg(h, { table: (t) => step(t, first(t), (r) => (r[0] = 0x80000009, r)) })],
    ["a different size at the end", dmg(h, { koly: (k) => set64(k, 492, n + 8) })],
    ["a place for more data", dmg(h, { koly: (k) => set64(k, 40, 5000) })],
    ["a word where there is none", dmg(h, { koly: (k) => (k[260] = 1, k) })],
  ], refused);
  await refused(dmg(h, { table: (t) => step(t, first(t), (r) => (r[5] -= 9, r)) }), /^Part of this disk image is damaged, so this page can’t read it\. Download it again\.$/, "a piece that's cut short");
  // The last block put first, in front of a bare disk. macOS 27.3 goes by it, and opens the other disk.
  const front = (() => { const two = dmg(e), k = Buffer.from(two.subarray(two.length - 512)), all = Buffer.concat([h, two.subarray(0, -512)]); set64(k, 24, h.length); set64(k, 216, h.length + Number(k.readBigUInt64BE(216))); k.copy(all); return all; })();
  await each([["the last block at the start", front], ["and something after the end", Buffer.concat([front, Buffer.alloc(512)])]], refused);
  // a disk that starts like a bare one, inside an image: a Mac reads the list at the end, and so does this page
  const both = Buffer.concat([e, dmg(h)]);
  assert.notEqual(await calm(both), "unchanged");
});

test("the disk: which part holds the files", async () => {
  const h = hfs({ "Test App.app": good }), e = hfs({ "Test App.app": evil }), basic = Buffer.from("a2a0d0ebe5b9334487c068b6b72699c7", "hex");
  assert.equal(await calm(dmg(gpt([{ disk: h }]))), "unchanged");
  assert.equal(await calm(dmg(apm([{ disk: h }]))), "unchanged");
  assert.equal(await calm(dmg(apm([{ disk: h }], { unit: 2048 }))), "unchanged");
  // A list of parts made for PCs, in front of a bare disk. macOS 27.3 goes by it, and opens the other disk.
  const pc = (d) => { const b = Buffer.concat([d, e]); b[450] = 0xaf; le32(d.length / 512, e.length / 512).copy(b, 454); b[510] = 0x55; b[511] = 0xaa; return b; };
  await each([
    ["a list for PCs in front", dmg(pc(h))], ["the same with no image around it", pc(h)], ["the same in front of the older list", dmg(pc(apm([{ disk: h }])))], ["and of APFS", pc(unpack(mac("apfs-bare.dmg")).subarray(0, 2595 * 4096))],
    ["something in front of the new list", (() => { const g = gpt([{ disk: h }]); g[3] = 1; return dmg(g); })()], ["something in front of the files", (() => { const x = Buffer.from(h); x[3] = 1; return dmg(x); })()], ["the start of another file system behind", (() => { const x = Buffer.from(h); x.write("BEA01", 32769); return dmg(x); })(), /uses an old kind of file system/],
    ["two disks", dmg(gpt([{ disk: h }, { disk: e }])), MANY], ["two disks in the old list", dmg(apm([{ disk: h }, { disk: e }])), MANY],
    ["a disk for Windows beside it", dmg(gpt([{ disk: h }, { disk: e, kind: basic }])), MANY], ["the same in the old list", dmg(apm([{ disk: h }, { disk: e, name: "DOS_FAT_32" }])), MANY],
    ["two copies of the list that differ", dmg(gpt([{ disk: h }], { second: (t) => (t[100] = 1, t) }))],
    ["a list whose sum is wrong", (() => { const g = gpt([{ disk: h }]); g[1024 + 60] ^= 1; return dmg(g); })()],
    ["parts that overlap", dmg(gpt([{ disk: h }, { disk: e, kind: Buffer.from("28732ac11ff8d211ba4b00a0c93ec93b", "hex") }], { edit: (t) => (t.writeUInt32LE(60, 128 + 32), t) }))],
    ["a part that's longer than the disk", dmg(gpt([{ disk: h }], { edit: (t) => (t.writeUInt32LE(9e6, 40), t) }))],
    ["HFS+ where APFS should be is fine, but not two kinds in one", (() => { const x = Buffer.from(h); x.write("NXSB", 32); return dmg(x); })()],
    ["a list of parts on a disk that has none", (() => { const x = Buffer.from(h); x.write("EFI PART", 512); return dmg(x); })()],
    ["a list with a wrong sum of its own", (() => { const g = gpt([{ disk: h }]); g[512 + 60] ^= 1; return dmg(g); })()], ["the two lists point at each other wrongly", (() => { const g = gpt([{ disk: h }]); g[512 + 32] ^= 1; return dmg(g); })()],
    ["no mark that the new list is in use", (() => { const g = gpt([{ disk: h }]); g[450] = 0xaf; return dmg(g); })()], ["a part in the oldest list too", (() => { const g = gpt([{ disk: h }]); g[466] = 0xaf; return dmg(g); })()],
    ["a map with another count in one row", (() => { const g = apm([{ disk: h }]); g[1024 + 7] ^= 1; return dmg(g); })()], ["a map with blocks of an odd size", (() => { const g = apm([{ disk: h }]); g.writeUInt16BE(1024, 2); return dmg(g); })()],
    ["a part with no file system", dmg(gpt([{ disk: Buffer.alloc(131072) }]))], ["a part that's too small", dmg(gpt([{ disk: Buffer.alloc(4096, 1) }]))],
    ["both kinds of list", (() => { const g = gpt([{ disk: h }]); g.write("ER"); return dmg(g); })()],
    ["two maps that differ, for blocks of two sizes", dmg(apm([{ disk: h }, { disk: h, name: "Apple_Free" }], { unit: 2048, second: [64 + h.length / 512, 64] }))],
  ], refused);
  assert.equal(await calm(dmg(gpt([{ disk: h, kind: APFS }]))), "unchanged", "the file system is told by what's in it, as on a Mac");
});

test("HFS+: a record that a Mac wouldn't find, or would find elsewhere", async () => {
  const swap = (r, a, b) => { const c = [...r]; [c[a], c[b]] = [c[b], c[a]]; return c; }, tree = { "Test App.app": good, "other.txt": Buffer.from("x") };
  const nodes = (f) => dmg(hfs(tree, { nodes: (b) => { f(b); return b; } })), find = (r, name) => r.findIndex((x) => x.name === name), record = (name, f) => dmg(hfs(tree, { edit: (r) => { f(r[find(r, name)].data); return r; } }));
  // the list of unfinished work, in a block that nothing else uses
  const journal = (left, magic = "xLNJ", flags = 1) => dmg(hfs(tree, { header: (h, d) => { h.writeUInt32BE(0x2100, 4); h.writeUInt32BE(2, 12); const j = d.subarray(8192); j.writeUInt32BE(flags, 0); j.writeBigUInt64BE(8192n + 512n, 36); j.write(magic, 512); le32(0x12345678, 512, 0, 512 + left).copy(j, 516); } }));
  assert.equal(await calm(journal(0)), "unchanged");
  await each([
    ["records out of order", dmg(hfs(tree, { edit: (r) => swap(r, find(r, "Info.plist"), find(r, "MacOS")) }))],
    ["a record that's there twice", dmg(hfs(tree, { edit: (r) => { const i = find(r, "Info.plist"); return [...r.slice(0, i), r[i], ...r.slice(i)]; } }))],
    ["two files with one number", dmg(hfs(tree, { edit: (r) => { const a = r[find(r, "other.txt")], b = r[find(r, "Info.plist")]; b.data.copy(a.data, 8, 8, 12); return r; } }))],
    ["a leaf that says another is next", nodes((b) => b.writeUInt32BE(0, 4096))],
    ["an index that points at the wrong leaf", nodes((b) => { const top = b.readUInt32BE(14 + 2), at = b.readUInt16BE(top * 4096 + 4094), len = b.readUInt16BE(top * 4096 + at); b.writeUInt32BE(2, top * 4096 + at + 2 + len); })],
    ["an index with another key than its leaf", nodes((b) => { const top = b.readUInt32BE(16), at = b.readUInt16BE(top * 4096 + 4092); b.writeUInt32BE(1, top * 4096 + at + 2); })],
    ["an index with a later name than its leaf, so that a search goes past it", dmg(hfs({ ...tree, ...Object.fromEntries("abcdefghijk".split("").map((x) => [x + ".txt", Buffer.from(x)])) }, { nodes: (b) => {
      const top = b.readUInt32BE(16) * 4096, at = Array.from({ length: b.readUInt16BE(top + 10) }, (x, i) => top + b.readUInt16BE(top + 4094 - 2 * i)).findLast((k) => b.readUInt32BE(k + 2) === 2 && b.readUInt16BE(k + 6));
      b.writeUInt16BE(0x7a, at + 8); return b; } }))],
    ["short keys, which a Mac reads another way", nodes((b) => b.writeUInt16BE(37, 34))], ["no mark for long keys", nodes((b) => b.writeUInt32BE(4, 52))], ["no mark for keys of any length", nodes((b) => b.writeUInt32BE(2, 52))],
    ["a count that's too low", nodes((b) => b.writeUInt32BE(5, 14 + 6))],
    ["not put away properly", dmg(hfs(tree, { header: (h) => { h.writeUInt32BE(0, 4); } }))],
    ["work left to finish", journal(1)], ["a list of work that isn't there", journal(0, "XXXX")], ["work kept on another disk", journal(0, "xLNJ", 2)],
    ["a record of an unknown kind", record("other.txt", (d) => d.writeUInt16BE(7, 0))], ["a file with no number", record("other.txt", (d) => d.writeUInt32BE(0, 8))], ["the top of the disk with another number", dmg(hfs(tree, { edit: (r) => { r.find((x) => x.parent === 1).data.writeUInt32BE(3, 8); return r; } }))],
    ["a node at the wrong height", nodes((b) => { b[4096 + 9] = 2; })], ["a leaf that calls itself something else", nodes((b) => { b[4096 + 8] = 0; })], ["records that overlap in a leaf", nodes((b) => b.writeUInt16BE(b.readUInt16BE(8192 - 4) - 2, 8192 - 4))],
    ["a loop", nodes((b) => { const top = b.readUInt32BE(16), at = b.readUInt16BE(top * 4096 + 4094), len = b.readUInt16BE(top * 4096 + at); b.writeUInt32BE(top, top * 4096 + at + 2 + len); })],
    ["a wrong last leaf", nodes((b) => b.writeUInt32BE(1, 14 + 14))], ["a wrong first leaf", nodes((b) => b.writeUInt32BE(2, 14 + 10))], ["a tree of another size than it says", nodes((b) => b.writeUInt32BE(b.readUInt32BE(14 + 22) + 1, 14 + 22))],
    ["bigger than its disk", dmg(hfs(tree, { header: (h) => { h.writeUInt32BE(9e6, 44); } }))],
    ["big and small letters told apart, on a disk that says they aren't", dmg(hfs(tree, { x: true, header: (h) => { h.writeUInt16BE(0x482b, 0); h.writeUInt16BE(4, 2); } }))],
  ], refused);
});
test("HFS+: letters outside plain English, and files in many pieces", async () => {
  const names = { "Test App.app": good, "\u0436.txt": Buffer.from("x"), "\u0438.txt": Buffer.from("x") }, find = (r, n) => r.findIndex((x) => x.name === n);
  assert.equal(await calm(dmg(hfs(names))), "unchanged");
  await refused(dmg(hfs(names, { edit: (r) => { const c = [...r], a = find(r, "\u0436.txt"), b = find(r, "\u0438.txt"); [c[a], c[b]] = [c[b], c[a]]; return c; } })), null, "out of order");
  await refused(dmg(hfs(names, { edit: (r) => { r.find((x) => x.parent === 1).data.writeUInt16BE(2, 0); return r; } })), null, "the top of the disk is a file");
  const spread = (f) => dmg(hfs(names, { scatter: f }));
  assert.equal(await calm(spread((r) => { assert.ok(r.length > 0); return r; })), "unchanged");
  await each([
    ["the rest of a file isn't listed", spread(() => [])], ["it's listed in the wrong place", spread((r) => { r[0].key.writeUInt32BE(9, 8); return r; })], ["it's listed for the other half of the file", spread((r) => { r[0].key[2] = 255; return r; })],
    ["it's outside the disk", spread((r) => { r[0].data.writeUInt32BE(9e6, 0); return r; })],
  ], appRefused);
});
test("names that differ only by the size of a letter, or by a mark that can't be seen", async () => {
  const bad = evil.Contents["Info.plist"], X = { x: true };
  await each([
    ["two lists of settings", image(with_({ "info.plist": bad }), {}, X)], ["only the one with the wrong name", image((() => { const { "Info.plist": p, ...rest } = good.Contents; return { Contents: { ...rest, "INFO.PLIST": p } }; })(), {}, X)],
    ["two folders of programs", image(with_({ macos: evil.Contents.MacOS }), {}, X)], ["two main programs", image(with_({ MacOS: { ...good.Contents.MacOS, "test app": evil.Contents.MacOS["Test App"] } }), {}, X)],
    ["two folders in the app", image({ ...good, contents: evil.Contents }, {}, X)], ["a mark that can't be seen", image(with_({ "Info\u200d.plist": bad }), {}, X)],
    ["settings that a Mac likes better", image(with_({ "Info-macos.plist": bad }))], ["the same with other letters", image(with_({ "INFO-MacOS.plist": bad }))], ["settings for one kind of computer", image(with_({ "Info~mac.plist": bad }))],
  ], appRefused);
});
test("links in place of files", async () => {
  const hard = (id) => ({ body: "", record: (b) => { b.write("hlnkhfs+", 48, "latin1"); b.writeUInt32BE(id, 44); } });
  await each([
    ["settings", image(with_({ "Info.plist": { link: "../../other.plist" } }))], ["the main program", image(with_({ MacOS: { "Test App": { link: "../Resources/words.txt" } } }))],
    ["the folder of programs", image(with_({ MacOS: { link: "Other" }, Other: good.Contents.MacOS }))], ["the folder of everything", image({ Contents: { link: "Real" }, Real: good.Contents })],
    ["a second name for one file", image(with_({ "Info.plist": hard(99) }))], ["the main program too", image(with_({ MacOS: { "Test App": hard(99) } }))],
    ["the list of files", image(with_({ _CodeSignature: { CodeResources: { link: "x" } } }))], ["the folder with the list", image(with_({ _CodeSignature: { link: "Other" }, Other: good.Contents._CodeSignature }))],
    ["a file that says it's packed, but isn't", image(with_({ "Info.plist": { body: "x", record: (b) => { b[41] = 0x20; } } }))],
    ["a pipe", image(with_({ MacOS: { "Test App": { body: "", record: (b) => { b.writeUInt16BE(0o10755, 42); } } } }))],
  ], appRefused);
  // an app that is itself a link is no app here, and it's shown as a shortcut
  const f = await facts(dmg(hfs({ "Test App.app": { link: "/Applications/Other.app" } })));
  assert.deepEqual([f.apps.length, f.top[0].kind, f.top[0].to], [0, "shortcut", "/Applications/Other.app"]);
});
test("a file in two places, or in none", async () => {
  // Two files may use the same blocks. A Mac reads both, and finds the same as this page.
  const shared = (n) => (r) => { const get = (x) => r.find((y) => y.name === x); get("Info.plist").data.copy(get("words.txt").data, n, n, 168); return r; };
  assert.equal(await calm(dmg(hfs({ "Test App.app": good }, { edit: shared(88) }))), "unchanged");
  const broken = (f) => dmg(hfs({ "Test App.app": good }, { edit: (r) => { f(r.find((x) => x.name === "Info.plist").data); return r; } }));
  // the runs of blocks are set after this, so change them in the finished tree
  const later = (f) => dmg(hfs({ "Test App.app": good }, { nodes: (b) => { const at = b.indexOf(Buffer.from("Info.plist", "utf16le").swap16()) + 20; f(b.subarray(at)); return b; } }));
  assert.equal(await calm(broken(() => {})), "unchanged"); assert.equal(await calm(later(() => {})), "unchanged");
  await each([
    ["blocks outside the disk", later((d) => d.writeUInt32BE(9e6, 88 + 16))], ["fewer blocks than it says", later((d) => d.writeUInt32BE(1, 88 + 12) && d.writeUInt32BE(0, 88 + 20))],
    ["longer than its blocks", later((d) => d.writeUInt32BE(90000, 88 + 4))], ["a hole in the list of its blocks", later((d) => { d.copy(d, 88 + 24, 88 + 16, 88 + 24); d.writeBigUInt64BE(0n, 88 + 16); })],
  ], appRefused);
});
test("hidden files, and a name that isn't what it seems", async () => {
  const hide = { body: "x", record: (b) => { b.writeUInt16BE(0x4000, 56); } }, alias = { body: "x", record: (b) => { b.writeUInt16BE(0x8000, 56); } };
  const f = await facts(dmg(hfs({ "Test App.app": good, "quiet.txt": hide, ".dot": Buffer.from("x"), "Old link": alias, "Folder.app/": Buffer.from("x") })));
  assert.deepEqual(Object.fromEntries(f.top.map((x) => [x.name, [x.kind, x.hidden]])), { "Test App.app": ["app", false], "quiet.txt": ["file", true], ".dot": ["file", true], "Old link": ["shortcut", false], "Folder.app/": ["file", false] });
  // an app in a hidden folder is still found and named with its place
  const g = await facts(dmg(hfs({ ".secret": { "Test App.app": good } })));
  assert.deepEqual([g.apps[0].where, g.apps[0].bad], [[".secret"], null]);
});

test("the settings: one name, two answers", async () => {
  const twice = (k, a, b) => { const p = plist(INFO).toString(); return Buffer.from(p.replace("<dict>", `<dict><key>${k}</key><string>${a}</string>`).replace("</dict>", (b == null ? "" : `<key>${k}</key><string>${b}</string>`) + "</dict>")); };
  const first = async (info) => (await facts(image(signed({ info })))).apps[0];
  assert.match((await first(twice("CFBundleExecutable", "Other", null))).bad, /unusual way/);
  assert.equal((await first(twice("CFBundleExecutable", "Test App", "Test App"))).bad, null, "the same answer twice is fine");
  let a = await first(twice("CFBundleIdentifier", "com.example.other", null));
  assert.equal(a.info.id, undefined, "this page doesn't choose one");
  a = await first(twice("LSMinimumSystemVersion", "10.9", "15.0"));
  assert.deepEqual(a.needs.map((n) => n.says), [undefined, undefined]);
  a = await first(plist({ ...INFO, "CFBundleIdentifier-other": "com.example.other" }));
  assert.equal(a.info.id, undefined);
  a = await first(twice("NSCameraUsageDescription", "Nothing", null));
  assert.deepEqual([a.asks.items[0].title, a.asks.items[0].reasons], ["Camera", []], "it asks, and the reason isn't clear");
  await each([
    ["a second key for the program", image(signed({ info: plist({ ...INFO, NSExecutable: "Other" }) }))], ["a name with a turn in it", image(signed({ info: plist({ ...INFO, CFBundleExecutable: "x:y" }) }))], ["a number for a name", image(signed({ info: plist({ ...INFO, CFBundleExecutable: 7 }) }))], ["a program in another folder", image(signed({ info: plist({ ...INFO, CFBundleExecutable: "../Resources/words.txt" }) }))],
    ["a program that isn't there", image(signed({ info: plist({ ...INFO, CFBundleExecutable: "Nope" }) }))], ["settings that aren't settings", image(signed({ info: Buffer.from("hello") }))],
    ["a list, not settings", image(signed({ info: plist(["a"]) }))], ["something after the end", image(signed({ info: Buffer.concat([plist(INFO), Buffer.from("<dict/>")]) }))],
  ], appRefused);
  // no name at all: a Mac takes the name of the folder
  const none = { ...INFO }; delete none.CFBundleExecutable;
  assert.equal(await calm(image(signed({ info: plist(none) }))), "unchanged");
});
test("settings that a Mac reads another way", async () => {
  const text = (f) => signed({ info: Buffer.from(f(plist(INFO).toString())) }), more = (s) => text((x) => x.replace("</dict>", s + "</dict>")), line = text((x) => x.replace("<string>Test App</string>", "<string>Test\r\nApp</string>"));
  // Checked on macOS 27.3: the first two start "Evil," and not "Test App."
  await each([
    ["a name for Macs only", image(signed({ info: plist({ ...INFO, "CFBundleExecutable-macos": "Evil" }), inside: {} }))], ["a mark at the start of the name, which a Mac leaves out", image(more("<key>\ufeffCFBundleExecutable</key><string>Evil</string>"))],
    ["a request for Macs only", image(signed({ info: plist({ ...INFO, "NSContactsUsageDescription-macos": "x" }) }))], ["and with other letters", image(signed({ info: plist({ ...INFO, "NSContactsUsageDescription~Mac": "x" }) }))],
    ["a mark in a request", image(more("<key>\ufeffNSContactsUsageDescription</key><string>x</string>"))], ["true or false for the program", image(signed({ info: plist({ ...INFO, CFBundleExecutable: false }) }))],
    ["a space that isn't one", image(more("\u00a0"))], ["half a letter", image(more("<key>a</key><string>&#xD800;</string>"))], ["a number that a Mac reads as less than zero", image(more("<key>a</key><integer>-0x10</integer>"))],
  ], async (b, want, what) => { const s = await facts(b).catch(() => null); assert.ok(s && s.apps[0].bad, what); });
  line.Contents.MacOS = { "Test\nApp": line.Contents.MacOS["Test App"], "Test\r\nApp": Buffer.from("#!/bin/sh\n") };
  assert.equal((await facts(image(line))).apps[0].script, true, "a Mac keeps both signs at the end of a line, and starts the script");
  const a = (await facts(image(signed({ info: plist({ ...INFO, OSSystemExtensionUsageDescription: "x", NFCReaderUsageDescription: "y" }) })))).apps[0];
  assert.deepEqual(a.asks.rest.slice(0, 2), ["OSSystemExtensionUsageDescription", "NFCReaderUsageDescription"], "requests that this page has no words for are listed");
});
test("an app with things where they don't belong", async () => {
  await each([
    ["a second app layout", image({ ...good, "Info.plist": evil.Contents["Info.plist"], "Test App": evil.Contents.MacOS["Test App"] })], ["versions", image({ ...good, Versions: { A: {} } })], ["a loose file", image({ ...good, "run.sh": Buffer.from("x") })],
  ], appRefused);
  // A hidden app doesn't come before one that a visitor would open.
  const flag = { edit: (l) => { for (const r of l) if (r.name === "Acme.app" && r.parent === 2) r.data.writeUInt16BE(0x4000, 56); return l; } };
  for (const [what, tree_, o] of [["by its name", { ".Acme.app": good, "Zoo.app": evil }], ["by a mark", { "Acme.app": good, "Zoo.app": evil }, flag], ["by its folder", { ".x": { "Acme.app": good }, Apps: { More: { "Zoo.app": evil } } }]])
    assert.deepEqual((await facts(dmg(hfs(tree_, o)))).apps.map((a) => [a.title.replace(".", ""), a.hidden]), [["Zoo", false], ["Acme", true]], what);
  // an app inside an app belongs to it
  const f = await facts(image(with_({ Helpers: { "Inner.app": evil } })));
  assert.deepEqual(f.apps.map((a) => a.title), ["Test App"]);
});

const how = { who, bag, own: OWN, id: "com.example.test", special: { 1: good.Contents["Info.plist"], 3: good.Contents._CodeSignature.CodeResources } };
const main = (m) => image(with_({ MacOS: { "Test App": m } }));
const part = (o = {}) => program({ sign: how, ...o }), arm = { cpu: SILICON, sub: 0, min: "11.0" };
test("a program for several Macs, with one of them out of sight", async () => {
  const intel = part(), silicon = part(arm), bad = part({ ...arm, sign: { ...how, who: other } });
  assert.equal(await calm(main(fat([intel, silicon]))), "unchanged");
  await each([
    ["one that the count leaves out", main(fat([intel, silicon, bad], { many: 2 }))], ["the same kind twice", main(fat([intel, silicon, bad]))], ["something between two", main(fat([intel, silicon], { gap: 7 }))],
    ["something after the last", main(fat([intel, silicon], { tail: "more" }))], ["none at all", main(fat([intel], { many: 0 }))], ["one that starts at an odd place", main((() => { const f = fat([intel, silicon]); f.writeUInt32BE(12, 44); f.writeUInt32BE(15, 24); f.writeUInt32BE(f.readUInt32BE(16) - 8, 16); return f; })())], ["a list that says another kind", main((() => { const f = fat([intel, silicon]); u32(SILICON, 0).copy(f, 8); return f; })())],
    ["two that overlap", main((() => { const f = fat([intel, silicon]); f.writeUInt32BE(f.readUInt32BE(16), 36); return f; })())], ["one that's outside the file", main((() => { const f = fat([intel, silicon]); f.writeUInt32BE(9e8, 40); return f; })())],
    ["a list in the 64-bit form", main((() => { const f = fat([intel, silicon]); f.writeUInt32BE(0xcafebabf, 0); return f; })())], ["a kind of Mac that nobody made", main(part({ cpu: INTEL + 1 }))],
  ], appRefused);
  await each([["one signed by someone else", main(fat([intel, bad])), "unchecked"], ["one not signed", main(fat([intel, part({ ...arm, sign: null })])), "unchecked"], ["one signed by nobody", main(fat([intel, part({ ...arm, sign: { ...how, who: null } })])), "unchecked"]], says);
});
test("a signature that doesn't cover the whole program", async () => {
  const command = (type, a, b) => le32(type, 16, a, b);
  await each([
    ["more after the signature", main(Buffer.concat([part(), Buffer.from("more")]))], ["a signature that ends early", main(part({ wrong: -40 }))],
    ["two signatures", main(part({ commands: [command(0x1d, 9000, 40)] }))], ["two answers for the oldest macOS", main(part({ commands: [le32(0x32, 24, 1, 0xf0000, 0xf0000, 0)] }))],
    ["a command that's cut short", main((() => { const m = Buffer.from(part()); m.writeUInt32LE(20, 32 + 4); return m; })())], ["a different count of commands", main((() => { const m = Buffer.from(part()); m.writeUInt32LE(2, 16); return m; })())],
  ], appRefused);
  const books_ = (f) => main(part({ sign: { ...how, books: f } })), change = (at, x) => books_((l) => (l.forEach((b) => b.writeUInt32BE(x, at)), l));
  assert.equal(await calm(books_((l) => l)), "unchanged");
  await each([
    ["fewer bytes than the program has", change(32, 8192), "unchecked"], ["fewer pieces", change(28, 1), "unchecked"], ["pieces kept elsewhere", change(44, 60), "unchecked"], ["a second, longer limit", change(60, 100), "unchecked"],
    ["a kind of its own", change(8, 0x20700), "unchecked"], ["the settings not covered", books_((l) => (l.forEach((b) => b.fill(0, b.readUInt32BE(16) - 32, b.readUInt32BE(16))), l)), "unchecked"],
    ["the list of files not covered", books_((l) => (l.forEach((b) => b.fill(0, b.readUInt32BE(16) - 96, b.readUInt32BE(16) - 64)), l)), "unchecked"],
    ["the entitlements not covered", books_((l) => (l.forEach((b) => b.fill(0, b.readUInt32BE(16) - 160, b.readUInt32BE(16) - 128)), l)), "unchecked"],
    ["said to be a part of macOS", books_((l) => (l.forEach((b) => { b[38] = 14; }), l)), "unchecked"], ["one hash for all of it, which a Mac won't run", main(part({ sign: { ...how, page: 0 } })), "unchecked"],
    ["signed by nobody, with a name", books_((l) => (l.forEach((b) => b.writeUInt32BE(2, 12)), l)), "unchecked"],
    ["another name on the inside", main(part({ sign: { ...how, team: "ZZZZZ99999" } })), "unchecked"],
  ], says);
});
test("two code directories, for old and new Macs, that say different things", async () => {
  const two = { ...how, hashes: ["sha1", "sha256"] };
  assert.equal(await calm(main(part({ sign: two }))), "unchanged");
  const bad = (f) => main(part({ sign: { ...two, books: f } }));
  await each([
    ["the new one is for another program", bad(([a, b]) => { const c = Buffer.from(b); c[c.length - 1] ^= 1; return [a, c]; }), "changed"], ["the old one is", bad(([a, b]) => { const c = Buffer.from(a); c[c.length - 1] ^= 1; return [c, b]; }), "changed"],
    ["another name", bad(([a, b]) => { const c = Buffer.from(b); c.write("com.example.evil", 88); return [a, c]; }), "unchecked"], ["another setting", bad(([a, b]) => { const c = Buffer.from(b); c.writeUInt32BE(0, 12); return [a, c]; }), "unchecked"],
    ["the same kind twice", bad(([a]) => [a, a]), "unchecked"], ["a second one that the signature doesn't list", main(part({ sign: { ...two, cms: { list: [codeDirectory({ code: [], limit: 0 })] } } })), "unchecked"],
    ["no list at all", main(part({ sign: { ...two, cms: { list: null } } })), "unchecked"],
  ], says);
  assert.equal(await calm(main(part({ sign: { ...how, cms: { list: null } } }))), "unchanged", "old signatures have one directory and no list");
});
test("parts of a signature out of place", async () => {
  const fix = (f) => { const m = Buffer.from(part()), s = m.subarray(9000); f(s); return main(m); };
  await each([
    ["a part of an unknown kind", main(part({ sign: { ...how, blobs: [[0x10005, u32(0xfade0b01, 8)]] } })), "unchecked"], ["parts out of order", fix((s) => { const a = Buffer.from(s.subarray(12, 20)); s.copy(s, 12, 20, 28); a.copy(s, 20); }), "unchecked"],
    ["two parts in one place", fix((s) => s.copy(s, 24, 16, 20)), "unchecked"], ["something after the last part", fix((s) => s.writeUInt32BE(s.readUInt32BE(4) - 1, 4)), "unchecked"],
    ["entitlements in two forms that differ", main(part({ sign: { ...how, second: entitlementsDer({ ...OWN, "com.apple.security.device.camera": false }) } })), "unchecked"],
    ["a short count of parts", fix((s) => s.writeUInt32BE(s.readUInt32BE(8) - 1, 8)), "unchecked"], ["an entitlement named twice in the second form", main(part({ sign: { ...how, xml: null, second: (() => { const b = Buffer.from(entitlementsDer({ aaaa: true, aaab: true })); b[b.lastIndexOf("aaab") + 3] = 97; return b; })() } })), "unchecked"],
    ["an entitlement named twice", main(part({ sign: { ...how, second: null, xml: Buffer.from(entitlementsXml(OWN).toString("latin1").replace("com.example.number", "com.apple.security.device.camera"), "latin1") } })), "unchecked"],
  ], says);
  const f = await facts(main(part({ sign: { ...how, second: entitlementsDer({}) } })));
  assert.deepEqual([f.apps[0].asks.partial, f.apps[0].asks.box], [true, undefined], "and then this page can't say what it asks for");
});
test("a program with the signature of another, and Apple's ticket for that one", async () => {
  // The real signature, copied whole onto a longer program. The ticket names the signature's hash.
  const real = part(), other_ = Buffer.from(part({ length: 10000 })), sig = real.subarray(9000), all = [];
  for (let i = sig.indexOf(u32(0xfade0c02)); i >= 0; i = sig.indexOf(u32(0xfade0c02), i + 4)) all.push(sig.subarray(i, i + sig.readUInt32BE(i + 4)));
  sig.copy(other_, 10000);
  const pass = ticket(A, all), on = async (m, o = {}, t = pass) => { const f = await facts(image(with_({ MacOS: { "Test App": m }, ...(t && { CodeResources: t }) }), o)); return DMGCORE.sign(f, f.apps[0]); };
  let s = await on(real);
  assert.deepEqual([s.state, s.ticket, s.asks.box, s.asks.partial], ["unchanged", "match", true, false]);
  s = await on(other_);
  assert.deepEqual([s.state, s.ticket], ["unchecked", "unread"], "the ticket isn't for this program");
  assert.deepEqual([s.asks.box, s.asks.partial, s.asks.items.length > 0], [undefined, true, true], "and nobody knows whether a Mac would go by the list");
  s = await on(other_, { stapled: pass }, null);
  assert.deepEqual([s.state, s.ticket], ["unchecked", "unread"], "nor is the one on the disk image");
  // A Mac goes by the strongest hash. SHA-1 can be forged, so a ticket that names only that isn't enough.
  const turned = part({ sign: { ...how, hashes: ["sha256", "sha1"] } }), tail = turned.subarray(9000), two = [];
  for (let i = tail.indexOf(u32(0xfade0c02)); i >= 0; i = tail.indexOf(u32(0xfade0c02), i + 4)) two.push(tail.subarray(i, i + tail.readUInt32BE(i + 4)));
  assert.deepEqual([two.length, (await on(turned, {}, ticket(A, [two[0]]))).ticket, (await on(turned, {}, ticket(A, [two[1]]))).ticket], [2, "match", "other"]);
  s = await on(part({ sign: null }));
  assert.deepEqual([s.state, s.ticket], ["unsigned", "other"], "a ticket beside a program with no signature isn't left out");
});
test("the last macOS version comes from the right program", async () => {
  const f = await facts(main(fat([part({ min: "10.13" }), part({ ...arm, min: "15.0" })])));
  assert.deepEqual(f.apps[0].needs.map((n) => [n.name, n.says, n.built]), [["Intel", "10.13", "10.13"], ["Apple silicon", "11", "15"]]);
});

test("the image's own signature, with something it doesn't cover", async () => {
  const h = hfs({ "Test App.app": good }), state = async (o, f = (b) => b) => { const x = await facts(f(dmg(h, { sign: { who, bag }, ...o }))); return (await DMGCORE.image(x)).state; };
  assert.equal(await state({}), "unchanged");
  const edit = (f) => ({ sign: { who, bag, books: (l) => (l.forEach(f), l) } });
  assert.equal(await state(edit((b) => b.writeUInt32BE(500, 32))), "unchecked", "fewer bytes than there are");
  assert.equal(await state(edit((b) => b.fill(0, b.readUInt32BE(16) - 192, b.readUInt32BE(16) - 160))), "unchecked", "the last block not covered");
  assert.equal(await state({ sign: { who, bag, hashes: ["sha1", "sha256"] } }), "unchecked", "two directories, which Apple's tool doesn't write here");
  assert.equal(await state({ sign: { who, bag, page: 12 } }), "unchecked");
  const b = dmg(h, { sign: { who, bag } }), k = b.length - 512;
  const moved = Buffer.from(b); moved.writeUInt32BE(moved.readUInt32BE(k + 300) - 8, k + 300);
  assert.match(await sentence(moved), ODD, "a signature that starts elsewhere");
  const cut = Buffer.from(b); cut.fill(0, k + 296, k + 312);
  assert.match(await sentence(cut), ODD, "one that's there, but isn't mentioned");
});

test("APFS: several states, disks, and snapshots", async () => {
  const start = unpack(mac("apfs-bare.dmg")), NEWEST = (x) => x.all.filter((o) => o.kind === 0x80000001 && o.n).sort((a, b) => b.time - a.time)[0];
  const change = (f) => { const d = Buffer.from(start), x = apfs(d); f(x, d); return dmg(d, { how: "raw" }); }, one = (x, kind, sub) => { const l = x.all.filter((o) => (o.kind & 0xffff) === kind && (sub == null || o.sub === sub)); return l.sort((a, b) => b.time - a.time)[0]; };
  assert.equal(await calm(change(() => {})), "adhoc");
  const edit = (pick, f) => change((x, d) => { const o = pick(x); f(o.u, x, d); x.seal(o.u); if (pick === NEWEST) o.u.copy(d); });
  const VOLUME = (x) => one(x, 13), FILES = (x) => one(x, 2, 14), MAP = (x) => one(x, 11), LEAF = (x) => x.all.filter((o) => [2, 3].includes(o.kind & 0xffff) && o.sub === 14 && !o.u.readUInt16LE(34)).sort((a, b) => b.time - a.time)[0];
  assert.ok(FILES(apfs(start)) && LEAF(apfs(start)));
  await each([
    ["a second disk", edit(NEWEST, (u) => u.writeUInt32LE(1030, 192)), MANY], ["no disk", edit(NEWEST, (u) => u.fill(0, 184, 192)), /has no files that a Mac would show/],
    ["locked files", edit(VOLUME, (u) => u.writeUInt32LE(8, 264)), /^The files in this disk image are locked with a password\./],
    ["a snapshot in the list of blocks", edit(MAP, (u) => u.writeUInt32LE(1, 72))], ["a state to go back to", edit(VOLUME, (u) => u.writeUInt32LE(5, 160))], ["features this page doesn't know", edit(VOLUME, (u) => u.writeUInt32LE(u.readUInt32LE(56) | 64, 56))],
    ["an index entry that points at no block", edit(MAP, (u, x) => { const t = one(x, 2, 11).u; for (let i = 1; i <= t.readUInt32LE(36); i++) t.writeUInt32LE(0, 4096 - 40 - 16 * i + 8); x.seal(t); })],
    ["a block that calls itself another", edit(LEAF, (u) => u.writeUInt32LE(u.readUInt32LE(8) + 1, 8))], ["a node with odd marks", edit(LEAF, (u) => u.writeUInt16LE(u.readUInt16LE(32) | 8, 32))], ["a top with another size of block", edit(NEWEST, (u) => u.writeUInt32LE(8192, 36))],
    ["a volume that isn't one", edit(VOLUME, (u) => u.write("NOPE", 32))], ["one block fewer in the map of objects", edit((x) => one(x, 2, 11), (u) => u.writeUInt32LE(u.readUInt32LE(4096 - 16) + 1, 4096 - 16))],
    ["a disk joined to another", edit(NEWEST, (u) => u.writeUInt32LE(5, 1240))],
    ["a sum that's wrong", change((x) => { LEAF(x).u[4000] ^= 1; })], ["records out of order", edit(LEAF, (u) => { const p = 56 + u.readUInt16LE(40), a = Buffer.from(u.subarray(p, p + 8)); u.copy(u, p, p + 8, p + 16); a.copy(u, p + 8); })],
    ["a count that's too low", edit(FILES, (u) => u.writeUInt32LE(3, 4096 - 16))], ["a block of another kind", edit(LEAF, (u) => u.writeUInt32LE(11, 24))],
    ["a name that a search wouldn't find", edit((x) => x.all.filter((o) => o.sub === 14 && !o.u.readUInt16LE(34) && o.u.includes("Info.plist\0")).sort((a, b) => b.time - a.time)[0], (u) => { const at = u.indexOf("Info.plist\0"); u[at - 1] ^= 4; })],
  ], async (b, want, what) => { const s = await sentence(b); if (s || want) assert.match(s, want || ODD, what); else await appRefused(b, null, what); });
  // The newest state, not written to the end. macOS 27.3 then goes back to the one before, which can
  // hold other files. The first four were tried there.
  const part_ = (kind, f) => change((x) => { const o = x.all.filter((y) => y.kind === kind).sort((a, b) => b.time - a.time)[0]; f(o.u, x); });
  const MAPS = 0x4000000c, SPACE = 0x80000005, seal_ = (f) => (u, x) => { f(u); x.seal(u); };
  await each([
    ["its list of parts has a wrong sum", part_(MAPS, (u) => { u[0] ^= 1; })], ["the list isn't there", part_(MAPS, (u) => u.fill(0))], ["the list doesn't end", part_(MAPS, seal_((u) => u.writeUInt32LE(0, 32)))], ["the map of free space has a wrong sum", part_(SPACE, (u) => { u[0] ^= 1; })],
    ["the list is from another time", part_(MAPS, seal_((u) => u.writeUInt32LE(3, 16)))], ["a part from another time", part_(SPACE, seal_((u) => u.writeUInt32LE(3, 16)))], ["a part with another number", part_(SPACE, seal_((u) => u.writeUInt32LE(9, 8)))], ["a part of another kind", part_(0x80000011, seal_((u) => u.writeUInt32LE(0x80000012, 24)))],
    ["a part outside its place", part_(MAPS, seal_((u) => u.writeUInt32LE(120, 40 + 32)))], ["a list with no parts", part_(MAPS, seal_((u) => u.writeUInt32LE(0, 36)))], ["a map of another disk", part_(SPACE, seal_((u) => u.writeUInt32LE(7, 48)))],
    ["a first block that isn't a copy", change((x) => { const u = x.at(0); u.writeUInt32LE(77, 1300); x.seal(u); })], ["the list is said to be elsewhere", edit(NEWEST, (u) => u.writeUInt32LE(0, 136))],
    ["a block from later", edit((x) => x.all.filter((o) => o.kind === 0x40000002 && o.sub === 11).sort((a, b) => b.time - a.time)[0], (u) => {   // a second entry for the same thing, one step newer
      const toc = 56 + u.readUInt16LE(40), k = toc + u.readUInt16LE(42), end = 4096 - 40;
      u.writeUInt32LE(2, 36); u.writeUInt32LE(2, 4096 - 16); u.writeUInt16LE(16, toc + 4); u.writeUInt16LE(32, toc + 6);
      u.copy(u, k + 16, k, k + 16); u.writeUInt32LE(5, k + 24); u.copy(u, end - 32, end - 16, end); u.writeUInt32LE(120, end - 24);
    })], ["a block that's older than its entry", edit(VOLUME, (u) => u.writeUInt32LE(3, 16))],
  ], refused);
  // One record of a file, changed. `name` finds the file by its name.
  const file = (name, kind, f) => change((x) => {
    const leaves = x.all.filter((o) => [2, 3].includes(o.kind & 0xffff) && o.sub === 14 && !o.u.readUInt16LE(34)), all = leaves.flatMap((o) => records(o.u).map((r) => ({ ...r, u: o.u })));
    const own = kind === 9 ? null : all.filter((r) => r.name === name).map((r) => r.u.readUInt32LE(r.v)), hit = all.filter((r) => r.kind === kind && (own ? own.includes(r.id) : r.name === name));
    assert.ok(hit.length, name); for (const r of hit) { f(r.u, r, all); x.seal(r.u); }
  });
  assert.equal(await calm(file("Info.plist", 3, () => {})), "adhoc");
  await each([
    ["a file that starts late", file("Info.plist", 8, (u, r) => u.writeUInt32LE(4096, r.k + 8))], ["a file outside the disk", file("Info.plist", 8, (u, r) => u.writeUInt32LE(9e6, r.v + 8))], ["a file with no blocks", file("Info.plist", 8, (u, r) => u.writeUInt32LE(0, r.v))],
    ["said to be packed, but isn't", file("Info.plist", 3, (u, r) => u.writeUInt32LE(u.readUInt32LE(r.v + 68) | 0x20, r.v + 68))],
  ], appRefused);
  await each([
    ["a folder that a Mac takes for a link", file("MacOS", 3, (u, r) => u.writeUInt16LE(0o120755, r.v + 80))], ["the folder of everything too", file("Contents", 3, (u, r) => u.writeUInt16LE(0o120755, r.v + 80))], ["a record with a longer key, which could be there twice", file("Info.plist", 3, (u, r) => u.writeUInt16LE(16, r.p + 2))],
    ["a pipe that calls itself a file", file("Info.plist", 3, (u, r) => u.writeUInt16LE(0o10755, r.v + 80))], ["a file that calls itself a link", file("Info.plist", 9, (u, r) => u.writeUInt16LE(10, r.v + 16))], ["a file that isn't there", file("Info.plist", 9, (u, r) => u.writeUInt32LE(99999, r.v))],
  ], refused);
  await appRefused(file("Info.plist", 3, (u, r) => u.writeUInt32LE(u.readUInt32LE(r.v + 68) | 0x40000000, r.v + 68)), null, "a file that's kept elsewhere");
  await refused(file("Resources", 9, (u, r, all) => { const m = all.find((y) => y.name === "MacOS"); u.writeUInt32LE(m.u.readUInt32LE(m.v), r.v); }), null, "one folder in two places");
  // Two states with one number can't both be the newest. One with a bad sum doesn't count, and a
  // newer one wins, as on a Mac.
  const add = (f, fix = true) => change((x, d) => { const top = NEWEST(x), v = Buffer.from(top.u), old = x.all.filter((o) => o.kind === 0x80000001 && o.n && o.n !== top.n).sort((a, b) => a.time - b.time)[0]; f(v); if (fix) x.seal(v); v.copy(d, old.n * 4096); });
  assert.equal(await calm(add((v) => v.writeUInt32LE(v.readUInt32LE(16) + 1, 16), false)), "adhoc", "a newer state that was never finished");
  await each([["a newer state with none of its parts", add((v) => v.writeUInt32LE(v.readUInt32LE(16) + 1, 16))], ["two newest states", add(() => {})], ["a newer state with other files", add((v) => { v.writeUInt32LE(v.readUInt32LE(16) + 1, 16); v.writeUInt32LE(4242, 184); })], ["a state from another disk", add((v) => { v.writeUInt32LE(v.readUInt32LE(16) + 1, 16); v[72] ^= 1; })]], refused);
});
test("a file kept packed, and plain bytes beside it", async () => {
  const d = unpack(mac("hfs-packed.dmg")), name = Buffer.from("Paint Mixer", "utf16le").swap16(), spots = [];
  for (let i = d.indexOf(name); i >= 0; i = d.indexOf(name, i + 4)) if (d.readUInt16BE(i + name.length) === 2) spots.push(i + name.length);
  assert.ok(spots.length, "found the record");
  const read = async (b) => { const { volume: v } = await globalThis.DISK.open(new Blob([dmg(b, { how: "raw" })])), a = v.apps[0], c = await v.child(a.id, "Contents"), r = await v.child(c.id, "MacOS"), f = await v.file(await v.child(r.id, "Paint Mixer")); return f.size; };
  const size = await read(d);
  assert.ok(size > 0);
  const off = Buffer.from(d); for (const s of spots) off[s + 41] &= ~0x20;
  await assert.rejects(read(off), (e) => ODD.test(e.say), "packed, but not said to be");
  const both = Buffer.from(d); for (const s of spots) both.writeUInt32BE(5, s + 92);
  await assert.rejects(read(both), Error, "both");
});
