// Reads disk images made by macOS (fixtures/mac), and signed ones built by build-dmg.mjs: what
// is in each one, who signed it, and whether it changed. Then damaged files, which must end in
// an answer or one sentence.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { CA, FOR_CODE, INFO, NOT_CA, OWN, SILICON, app, apple, books, cert, developer, dmg, entitlementsXml, gpt, hfs, idle, owned, pieces, plist, program, shared, ticket, unpack } from "./build-dmg.mjs";
import { calm, facts, sentence } from "./load.mjs";

const mac = (name) => readFileSync(new URL("fixtures/mac/" + name, import.meta.url));
const A = apple(), bag = [A.root, A.mid], who = developer("Example Maker", "ABCDE12345", A.mid);
Object.assign(globalThis.DMGCORE.ROOTS, A.ROOTS);
const { DMGCORE, PLIST, UNPACK, SIGNCORE } = globalThis;
const flip = (b, at, by = 1) => { const c = Buffer.from(b); c[at] ^= by; return c; };
const image = (a, more = {}, how) => dmg(hfs({ "Test App.app": a, ...more }), how);
const both = async (b) => { const f = await facts(b); return [f, f.apps[0] && await DMGCORE.sign(f, f.apps[0]), await DMGCORE.image(f)]; };
const signed = (o = {}) => app({ who, bag, ...o });
const sum = (u) => crypto.createHash("sha256").update(u).digest("hex").slice(0, 16);

// Every file on a disk, with the hash of what is in it.
async function all(b) {
  const { volume: v } = await globalThis.DISK.open(new Blob([b])), out = {};
  const walk = async (id, at) => {
    for (const e of await v.at(id)) {
      if (e.kind === "folder") await walk(e.id, at + e.name + "/");
      else out[(at + e.name).normalize("NFC")] = e.kind === "link" ? "→ " + await v.target(e) : e.kind === "file" ? await v.file(e).then((f) => f.read(0, f.size)).then(sum) : e.kind;
    }
  };
  await walk(v.top, "");
  return out;
}
// The same six files are in every image made on the Mac. The hashes are from `shasum` there.
const FILES = {
  "Applications": "→ /Applications", "Read me é.txt": "245ee9e76ebf93ad", "Paint Mixer.app/Contents/Info.plist": "e3806038d1550fa3", "Paint Mixer.app/Contents/MacOS/Paint Mixer": "5b01ef79f71f8de6",
  "Paint Mixer.app/Contents/Resources/colors.txt": "ea94b9b2c4e68f7d", "Paint Mixer.app/Contents/_CodeSignature/CodeResources": "b4184b826cea1f45",
};

for (const name of ["hfs-UDRO", "hfs-UDZO", "hfs-UDBZ", "hfs-ULFO", "hfs-ULMO", "hfs-UDCO", "hfs-apm", "hfs-bare", "hfsx", "apfs-UDZO", "apfs-UDBZ", "apfs-ULFO", "apfs-ULMO", "apfs-UDCO", "apfs-bare", "apfs-case"]) {
  test("made by macOS: " + name, async () => {
    const [f, sig, img] = await both(mac(name + ".dmg")), a = f.apps[0];
    assert.deepEqual(await all(mac(name + ".dmg")), FILES);
    assert.deepEqual([f.format, f.name, f.apps.length, a.bad, a.title, a.script], [/^a/.test(name) ? "APFS" : "HFS+", "Paint Mixer", 1, null, "Paint Mixer", undefined]);
    assert.deepEqual(f.top.map((x) => x.kind).sort(), ["app", "file", "shortcut"]);
    assert.deepEqual({ ...a.info }, { name: "Paint Mixer", id: "com.example.paintmixer", version: "2.1" });
    assert.deepEqual(a.needs, [{ name: "Intel", says: "10.13", built: "10.13" }, { name: "Apple silicon", says: "11", built: "11" }]);
    assert.deepEqual([a.asks.box, a.asks.partial, a.asks.items.map((x) => x.title), a.asks.rest], [true, false, ["Camera", "Photos", "More files"], ["com.apple.security.files.user-selected.read-only"]]);
    assert.deepEqual([sig.state, sig.ticket, img.state, img.ticket], ["adhoc", "none", "unsigned", "none"]);
  });
}
test("files that the file system keeps packed", async () => {
  const plain = { ...FILES, "hard.plist": FILES["Paint Mixer.app/Contents/Info.plist"], ".hidden/deep": undefined, "plain": sum("") };
  delete plain[".hidden/deep"];
  assert.deepEqual(await all(mac("apfs-packed.dmg")), plain);
  // one of them has a second name, and on HFS+ this page doesn't follow those
  const old = await all(mac("hfs-packed.dmg"));
  assert.deepEqual(old, { ...plain, "hard.plist": "other", "Paint Mixer.app/Contents/Info.plist": "other" });
});
test("what this page can't open gets a sentence of its own", async () => {
  const cases = [["locked.dmg", /^This disk image is locked with a password\./], ["split.dmg", /was split into several files/], ["split.002.dmgpart", /was split into several files/], ["sparse-start.sparseimage", /^This is a sparse disk image/],
    ["apfs-secret.dmg", /^The files in this disk image are locked with a password\./], ["apfs-two.dmg", /holds more than one disk/]];
  for (const [name, want] of cases) assert.match(await sentence(mac(name)), want, name);
  for (const b of ["", "hello ".repeat(999), Buffer.alloc(200000), Buffer.from("504b0304" + "00".repeat(2000), "hex")]) assert.match(await sentence(b), /^This isn’t a Mac disk image, or the file was cut short\.$/);
  const old = Buffer.alloc(200000); old.write("BD", 1024);
  assert.match(await sentence(old), /uses an old kind of file system/);
  assert.match(await sentence(dmg(Buffer.alloc(200000, "a").subarray(0, 131072))), /uses a file system this page doesn’t know/);
});

test("signed by a developer Apple knows", async () => {
  const [f, sig, img] = await both(image(signed(), { Applications: { link: "/Applications" }, ".hidden": Buffer.from("x"), "Install.pkg": Buffer.from("x"), "go.command": Buffer.from("x"), Folder: { "a.txt": Buffer.from("x") } }));
  assert.deepEqual(sig, { state: "unchanged", trust: "developer", name: "Example Maker", team: "ABCDE12345", ticket: "none", asks: f.apps[0].asks });
  assert.equal(img.state, "unsigned");
  assert.deepEqual(f.top.map((x) => [x.kind, x.name, x.hidden, x.to]).sort((a, b) => a[1] < b[1] ? -1 : 1), [["file", ".hidden", true, ""], ["shortcut", "Applications", false, "/Applications"], ["folder", "Folder", false, ""], ["installer", "Install.pkg", false, ""], ["app", "Test App.app", false, ""], ["script", "go.command", false, ""]]);
});
test("the kinds of signature a program can have", async () => {
  const state = async (o, by) => { const s = (await both(image(signed(o))))[1]; return by ? [s.state, s.trust, s.name] : s.state; };
  assert.equal(await state({ sign: null }), "unsigned");
  assert.equal(await state({ who: null }), "adhoc");
  assert.equal(await state({ sign: { hashes: ["sha1"] } }), "unchanged");
  assert.equal(await state({ sign: { hashes: ["sha1", "sha256"] } }), "unchanged");
  assert.equal(await state({ sign: { page: 14 } }), "unchanged");
  assert.equal(await state({ sign: { cms: { h: "sha1" } } }), "unchanged");
  assert.equal(await state({ sign: { tail: 5000 } }), "unchanged");
  assert.equal(await state({ sign: { second: null } }), "unchanged");
  assert.equal(await state({ slices: [{ cpu: SILICON, sub: 0, min: "11.0" }] }), "unchanged");
  assert.equal(await state({ slices: [{ old: true }] }), "unchanged");
  assert.equal(await state({ slices: [{}, { cpu: SILICON, sub: 0, sign: null }] }), "unchecked", "half of it isn't signed");
});
test("who gave out the certificate", async () => {
  const by = async (one, list = bag) => { const s = (await both(image(app({ who: Object.assign(one, { team: "ABCDE12345" }), bag: list }))))[1]; return [s.state, s.trust, s.name]; };
  const names = [["2.5.4.3", "Developer ID Application: Example Maker (ABCDE12345)"], ["2.5.4.11", "ABCDE12345"]];
  assert.deepEqual(await by(developer("Example Maker", "ABCDE12345", A.mid)), ["unchanged", "developer", "Example Maker"]);
  assert.deepEqual(await by(cert(names, A.mid, { more: [FOR_CODE] })), ["unchanged", "apple", names[0][1]], "one that isn't for sharing apps");
  const pay = [["2.5.4.3", "Merchant ID: merchant.example"], names[1]];
  assert.equal((await by(cert(pay, A.mid)))[0], "unchecked", "one that says no use");
  assert.equal((await by(cert(pay, A.mid, { more: [NOT_CA] })))[0], "unchecked", "nor one for payments, which a Mac wouldn't take");
  assert.deepEqual(await by(cert(names, null), []), ["unchanged", "none", names[0][1]], "made by its owner");
  // someone else's "Apple", down to the names
  const B = apple();
  assert.deepEqual((await by(developer("Example Maker", "ABCDE12345", B.mid), [B.root, B.mid]))[1], "none");
  assert.deepEqual((await by(developer("Example Maker", "ABCDE12345", B.mid), [A.root, A.mid, B.mid]))[1], "none");
  // a developer can't make certificates for others
  const leaf = developer("Other", "ZZZZZ99999", A.mid);
  assert.deepEqual((await by(developer("Example Maker", "ABCDE12345", leaf), [...bag, leaf]))[1], "none");
  const mark = cert([["2.5.4.3", "Test Developer ID"]], A.root), child = developer("Example Maker", "ABCDE12345", mark);
  assert.deepEqual((await by(child, [A.root, mark]))[1], "none", "the certificate between isn't one that may make others");
  const wrong = cert([["2.5.4.3", "Test Developer ID"]], null, { more: [CA] });
  assert.deepEqual((await by(developer("Example Maker", "ABCDE12345", wrong), [A.root, wrong]))[1], "none");
});
test("a team ID that isn't the certificate's", async () => {
  assert.equal((await both(image(signed({ sign: { team: "ZZZZZ99999" } }))))[1].state, "unchecked");
  assert.equal((await both(image(signed({ sign: { team: "" } }))))[1].state, "unchanged", "old signatures have none");
});

test("one changed byte in the main program shows as changed, wherever it is", async () => {
  const a = signed({ slices: [{}] }), main = a.Contents.MacOS["Test App"], seen = {}, extra = main.indexOf(A.root.cert);
  for (let i = 0; i < main.length; i += 97) {
    const f = await facts(image({ ...a, Contents: { ...a.Contents, MacOS: { "Test App": flip(main, i) } } })).catch(() => null), s = f && !f.apps[0].bad && await DMGCORE.sign(f, f.apps[0]), r = s ? s.state : "refused";
    seen[r] = (seen[r] || 0) + 1;
    // Apple's own certificate comes along in the file, but this page uses its copy of the key.
    // In the other certificates, a few bytes only say who made them, and then nobody vouches.
    if (i < extra || i >= extra + A.root.cert.length) assert.ok(s.state !== "unchanged" || s.trust !== "developer", String(i));
    if (i < main.indexOf(who.cert)) assert.notEqual(r, "unchanged", String(i));
    if (i > 1000 && i < 9000) assert.equal(r, "changed", String(i));
  }
  assert.ok(seen.changed > 80, JSON.stringify(seen));
  // the few bytes around the certificates that the signature doesn't cover: any other form is refused
  const cms = main.indexOf(Buffer.from([0x30, 0x80, 6, 9])), end = main.indexOf(who.cert);
  assert.ok(cms > 9000 && end > cms);
  for (let i = cms; i < end; i++) assert.notEqual(await calm(image({ ...a, Contents: { ...a.Contents, MacOS: { "Test App": flip(main, i) } } })), "unchanged", "byte " + i);
});
test("other changes after signing", async () => {
  const a = signed(), C = a.Contents, state = async (more) => (await both(image({ ...a, Contents: { ...C, ...more } })))[1].state;
  assert.equal(await state({}), "unchanged");
  assert.equal(await state({ "Info.plist": plist({ ...INFO, CFBundleShortVersionString: "9.9" }) }), "changed", "the settings");
  assert.equal(await state({ _CodeSignature: { CodeResources: plist({ files: {}, files2: { "x": 1 } }) } }), "changed", "the list of files");
  assert.equal(await state({ _CodeSignature: {} }), "unchecked", "no list of files");
  const at = C.MacOS["Test App"], swap = Buffer.from(at);
  const old = entitlementsXml(OWN), i = swap.indexOf(old.subarray(0, 300));
  swap.write("frue/", swap.indexOf("<true/>", i) + 1);
  assert.notEqual(await state({ MacOS: { "Test App": swap } }), "unchanged", "the entitlements");
  const other = developer("Other", "ZZZZZ99999", A.mid);
  assert.equal((await both(image(signed({ sign: { cms: { sign: other.key } } }))))[1].state, "changed", "signed with another key");
});
test("the disk image's own signature", async () => {
  const a = signed(), made = image(a, {}, { sign: { who, bag }, how: "raw" }), [, , img] = await both(made);
  assert.deepEqual(img, { state: "unchanged", trust: "developer", name: "Example Maker", team: "ABCDE12345", ticket: "none" });
  assert.equal((await both(image(a, {}, { sign: {} })))[2].state, "adhoc");
  // a byte in a corner of the disk that no file uses, and one in the last 512 that nobody reads
  const spot = made.indexOf(u16("words")) + 2000;
  assert.equal((await both(flip(made, spot)))[2].state, "changed");
  assert.equal((await both(flip(made, spot)))[1].state, "unchanged", "the app itself is still the same");
  assert.equal((await both(flip(made, made.length - 512 + 70)))[2].state, "changed", "the number of the image");
});
const u16 = (s) => Buffer.from(s);
test("Apple's ticket", async () => {
  const a = signed(), mine = books(a), others = books(signed({ info: plist({ ...INFO, CFBundleName: "Other" }) })), B = apple();
  assert.equal(mine.length, 2);
  const on = async (t, how) => (await both(image({ ...a, Contents: { ...a.Contents, CodeResources: t } }, {}, how)))[1].ticket;
  assert.equal(await on(ticket(A, mine)), "match");
  assert.equal(await on(ticket(A, [...others, ...mine])), "match");
  assert.equal(await on(ticket(A, others)), "other");
  assert.equal(await on(ticket(A, mine.slice(0, 1))), "other", "only half of the program");
  assert.equal(await on({ link: "_CodeSignature/CodeResources" }), "none", "old apps have a link there");
  assert.equal(await on(ticket(B, mine)), "unread", "someone else's Apple");
  assert.equal(await on(ticket(B, mine, { chain: [B.clerk, A.sys] })), "unread");
  assert.equal(await on(ticket(A, mine, { chain: [A.sys, A.sys] })), "unread", "a certificate that isn't for tickets");
  assert.equal(await on(ticket(A, mine, { chain: [cert([["2.5.4.3", "Test Ticket Signing"]], A.sys, { type: "P-256", more: [NOT_CA] }), A.sys] })), "unread", "nor one from the same maker, for something else");
  assert.equal(await on(ticket(A, mine, { key: B.clerk.key })), "unread");
  assert.equal(await on(ticket(A, mine, { count: 5 })), "unread");
  assert.equal(await on(ticket(A, mine, { extra: Buffer.alloc(3) })), "unread");
  assert.equal(await on(Buffer.from("nonsense")), "unread");
  const good = ticket(A, others);
  for (let i = 0; i < good.length; i += 31) assert.equal(await on(flip(good, i)), "unread", "byte " + i);
  // kept with the disk image
  const how = (t) => ({ sign: { who, bag }, stapled: t });
  const f = await both(image(a, {}, how((b) => ticket(A, [...b, ...mine]))));
  assert.deepEqual([f[1].ticket, f[2].ticket, f[2].state], ["image", "match", "unchanged"]);
  assert.equal((await both(image(a, {}, { stapled: ticket(A, mine) })))[1].ticket, "image", "an image that isn't signed can have one too");
  assert.equal((await both(image(a, {}, { stapled: ticket(A, others) })))[1].ticket, "other");
  assert.equal((await both(image(a, {}, { stapled: ticket(B, mine) })))[1].ticket, "unread");
});

test("the oldest macOS", async () => {
  const on = async (info, slices) => { const all = { ...INFO, ...info }; if (all.LSMinimumSystemVersion === null) delete all.LSMinimumSystemVersion; return (await facts(image(app({ info: plist(all), slices })))).apps[0].needs.map((n) => [n.says, n.built]); };
  const M1 = { cpu: SILICON, sub: 0, min: "11.0" };
  assert.deepEqual(await on({}, [{}, M1]), [["10.13", "10.13"], ["11", "11"]]);
  assert.deepEqual(await on({ LSMinimumSystemVersion: "10.9" }, [{ min: "10.15" }, M1]), [["10.9", "10.15"], ["11", "11"]]);
  assert.deepEqual(await on({ LSMinimumSystemVersion: "14.2.0" }, [{ min: "10.15", old: true }]), [["14.2", "10.15"]]);
  assert.deepEqual(await on({ LSMinimumSystemVersion: null }, [{}, M1]), [[null, "10.13"], [null, "11"]]);
  assert.deepEqual(await on({ LSMinimumSystemVersion: "12 (safe)" }, [{}]), [[undefined, "10.13"]]);
  assert.deepEqual(await on({ LSMinimumSystemVersionByArchitecture: { x86_64: "10.15", arm64: "12.0" } }, [{}, M1]), [["10.15", "10.13"], ["12", "11"]]);
  assert.deepEqual(await on({}, [{ min: null }]), [["10.13", null]]);
  assert.deepEqual(await on({}, [{ platform: 2 }]), [["10.13", undefined]], "built for a phone");
  const { older } = DMGCORE;
  assert.deepEqual([older("10.9", "10.13"), older("10.13", "10.9"), older("11", "11"), older("11", "11.0.1")], [true, false, false, true]);
});
test("what the app can ask for", async () => {
  const asks = async (info, own, sign) => (await facts(image(app({ info: plist({ ...INFO, ...info }), own, sign, slices: [{}] })))).apps[0].asks;
  let a = await asks({ NSMicrophoneUsageDescription: "Talk", NSLocationUsageDescription: "Here", NSLocationAlwaysUsageDescription: "Here", NSWhateverUsageDescription: "?" }, { "com.apple.security.device.audio-input": true, "com.apple.security.get-task-allow": false, "com.apple.developer.driverkit.transport.usb": ["x"], "com.apple.developer.homekit": [] });
  assert.deepEqual([a.box, a.partial, a.items.map((x) => [x.title, x.reasons]), a.rest], [false, false, [["Camera", ["To test the camera."]], ["Microphone", ["Talk"]], ["Location", ["Here"]], ["Drivers", []]], ["NSWhateverUsageDescription"]]);
  a = await asks({}, { "com.apple.security.app-sandbox": true, "com.apple.security.temporary-exception.files.absolute-path.read-write": ["/"] });
  assert.deepEqual([a.box, a.items.map((x) => x.title)], [true, ["Camera", "More files"]]);
  assert.equal((await asks({}, { "com.apple.security.app-sandbox": "yes" })).box, undefined);
  assert.equal((await asks({}, null)).box, false);
  assert.deepEqual((await asks({}, null, null)).partial, false, "no signature, no list");
  assert.equal((await asks({}, OWN, { second: Buffer.from(entitlementsXml({}))})).partial, true);
});
test("the second form of the entitlements says the same", () => {
  const { der, body } = SIGNCORE;
  assert.equal(body(der(owned("é"))).length, 2);
});

test("settings: what macOS reads, and nothing looser", () => {
  const P = (s, loose) => PLIST.parse(Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">${s}</plist>`), loose);
  const one = P("<dict><!-- <key>no</key> --><key>a</key><string>x &lt;&#x41;&amp;amp;</string><key>b</key><true/><key>c</key><array><integer>-7</integer><real>1.5</real></array></dict>");
  assert.deepEqual([...one], [["a", "x <A&amp;"], ["b", true], ["c", [-7, 1.5]]]);
  for (const bad of ["<dict><key>a</key></dict>", "<dict><key>a</key><string>1</string><key>a</key><string>2</string></dict>", "<dict>words<key>a</key><true/></dict>", "<dict><key>a</key><string>&nope;</string></dict>", "<dict><key>a</key><string>x\0y</string></dict>", "<dict><key>a</key><string><![CDATA[x]]></string></dict>", "<dict/><dict/>", "<string>x", "<dict><key>a</key><true>"])
    assert.throws(() => P(bad), Error, bad);
  // Real apps name a thing twice. macOS takes the last, so this does, and says when the two differ.
  const twice = P("<dict><key>a</key><string>1</string><key>a</key><string>2</string><key>b</key><true/><key>b</key><true/></dict>", true);
  assert.deepEqual([twice.get("a"), [...twice.twice]], ["2", ["a"]]);
});

test("damaged images end in an answer or a sentence, and soon", { timeout: 240000 }, async () => {
  let n = 0; const rand = (m) => { n = (n * 1103515245 + 12345) % 2147483648; return n % m; }, start = performance.now(), seen = {};
  const list = [["hfs-UDZO", 40], ["hfs-UDBZ", 40], ["hfs-ULFO", 60], ["hfs-ULMO", 40], ["hfs-UDCO", 40], ["apfs-UDZO", 30], ["apfs-ULFO", 40], ["hfs-packed", 30], ["apfs-packed", 30]];
  for (const [name, times] of list) {
    const good = mac(name + ".dmg");
    for (let i = 0; i < times; i++) {
      const b = Buffer.from(good), many = 1 + rand(3);
      for (let k = 0; k < many; k++) b[rand(b.length)] = rand(256);
      const r = await calm(b);
      seen[r] = (seen[r] || 0) + 1;
    }
  }
  assert.ok(seen.refused > 50 && !seen.unchanged, JSON.stringify(seen));
  assert.ok(performance.now() - start < 200000);
  for (const cut of [0, 1, 511, 512, 1023, 5000]) await calm(mac("hfs-UDZO.dmg").subarray(0, cut));
});
test("a small file that asks for a lot", { timeout: 60000 }, async () => {
  const { CAP } = DMGCORE, D = globalThis.DISK.CAP, bare = signed(), limit = async (caps, name, to, f) => { const was = caps[name]; caps[name] = to; try { return await f(); } finally { caps[name] = was; } };
  assert.equal(await calm(image(bare)), "unchanged");
  // 200 bytes that say a million things. With 24 steps, not 19, it took all the memory there is.
  const list = shared("aaaa", 19), xml = Buffer.concat([Buffer.from("fade717100000000", "hex"), list]); xml.writeUInt32BE(xml.length, 4);
  assert.equal(await calm(image(signed({ sign: { second: null, xml } }))), "unchecked", "in the signature");
  assert.equal(await calm(image(signed({ info: shared("LSMinimumSystemVersion", 19) }))), "refused", "in the settings");
  assert.throws(() => UNPACK.lzfse(idle(1), 0), Error, "blocks that hold much and give nothing");
  assert.match(await sentence(dmg(hfs({ "Test App.app": bare }, { blocks: 2000 }), { step: 8192 })), /damaged or built in an unusual way/, "one piece of 4 MB");
  // Packed inside its own record, a file is never longer than one piece.
  const d = unpack(mac("hfs-packed.dmg"));
  let at = -1, found = 0;
  while ((at = d.indexOf("fpmc", at + 1)) >= 0) if (d.readUInt32LE(at + 4) & 1) { d.writeUInt32LE(400e6, at + 8); found++; }
  assert.ok(found);
  const { volume: v } = await globalThis.DISK.open(new Blob([d]));
  let refused = 0;
  for (const id of v.folders.keys()) for (const e of await v.at(id)) if (e.kind === "file") await v.file(e).catch((x) => { refused += /too big/.test(x.message); });
  assert.equal(refused, found, "a record of a few bytes that says 400 MB");
  assert.equal(await limit(CAP, "list", 10, () => calm(image(bare))), "refused", "a long list of files");
  const sizes = (await both(image(bare)))[0].apps[0].program.map((s) => s.bytes.length);
  assert.equal(await limit(CAP, "signature", Math.max(...sizes), () => calm(image(bare))), "refused", "two signatures count together");
  const start = performance.now();
  assert.throws(() => PLIST.parse(Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><string>' + "&".repeat(16e6) + "</string></plist>")), /unknown sign/);
  assert.ok(performance.now() - start < 1500, "millions of signs, and not one is known");
  // the same pieces, unpacked again and again
  assert.equal(await limit(D, "kept", 0, () => limit(D, "work", 200000, () => calm(image(bare)))), "refused");
  // and no more work once nobody waits
  let reads = 0;
  await assert.rejects(DMGCORE.open(new Blob([image(bare)]), () => { if (++reads > 3) throw new Error("stale"); }), /stale/);
  assert.equal(reads, 4);
});
test("each kind of packing gives the exact size, or nothing", async () => {
  const noise = Buffer.from(Array.from({ length: 5000 }, (_, i) => i * 31 & 255));
  for (const how of ["zlib", "adc", "bzip2", "lzfse", "xz"]) for (const junk of [Buffer.alloc(0), Buffer.alloc(100), noise, Buffer.from("BZh91AY&SY"), Buffer.from("bvx2bvx$"), Buffer.from("fd377a585a00000004", "hex")])
    await assert.rejects(async () => UNPACK[how](junk, 4096), Error, how);
  assert.equal(Buffer.from(await UNPACK.bzip2(Buffer.from("425a68393141592653594eece83600000251800010400006449080200031064c4101a7a9a580bb9431f8bb9229c28482776741b0", "hex"), 12)).toString(), "hello world\n");
  assert.equal(UNPACK.crc32(Buffer.from("123456789")), 0xcbf43926);
});
test("a piece that is cut short, too long, or changed", async () => {
  const kinds = { "hfs-UDZO": ["zlib", 0x80000005, true], "hfs-UDCO": ["adc", 0x80000004], "hfs-UDBZ": ["bzip2", 0x80000006, true], "hfs-ULFO": ["lzfse", 0x80000007], "hfs-ULMO": ["xz", 0x80000008, true] }, plain = pieces(mac("hfs-UDRO.dmg"));
  assert.ok(plain.length);
  for (const [name, [how, kind, sums]] of Object.entries(kinds)) {
    const list = pieces(mac(name + ".dmg")).filter((p) => p[0] === kind);
    assert.ok(list.length > 1, name);
    for (const [, u, n] of list.sort((a, b) => a[1].length - b[1].length).slice(0, 3)) {
      const right = Buffer.from(await UNPACK[how](u, n)), no = (b, size, what) => assert.rejects(async () => UNPACK[how](b, size), Error, `${name}: ${what}`);
      assert.equal(right.length, n);
      for (const cut of [1, 2, 5, 9, 17]) await no(u.subarray(0, u.length - cut), n, "cut by " + cut);
      await no(u, n + 1, "a bigger size"); await no(u, n - 1, "a smaller size"); await no(Buffer.concat([u, Buffer.from([1])]), n, "one more byte");
      const step = Math.max(1, Math.floor(u.length / 60));
      for (let i = 0; i < u.length; i += step) {
        const got = await Promise.resolve().then(() => UNPACK[how](flip(u, i, 0x10), n)).then((x) => Buffer.from(x), () => null);
        assert.ok(!got || got.length === n && (!sums || right.equals(got)), `${name}: byte ${i}`);
      }
    }
  }
});
test("settings in the binary form", async () => {
  const make = (o) => { const objects = [], put = (x) => { const at = objects.length; objects.push(null); objects[at] = x === true ? [9] : typeof x === "number" ? [0x10, x] : typeof x === "string" ? [0x50 | x.length, ...Buffer.from(x)] : Array.isArray(x) ? [0xa0 | x.length, ...x.map(put)] : (([k, v]) => [0xd0 | k.length, ...k, ...v])([x.map.map((p) => put(p[0])), x.map.map((p) => put(p[1]))]); return at; };
    put(o); const body = [Buffer.from("bplist00")], at = []; let n = 8; for (const x of objects) { at.push(n); body.push(Buffer.from(x)); n += x.length; }
    const end = Buffer.alloc(32); end[6] = 1; end[7] = 1; end.writeUInt32BE(objects.length, 12); end.writeUInt32BE(n, 28); return Buffer.concat([...body, Buffer.from(at), end]); };
  const o = { map: [["CFBundleExecutable".slice(0, 14), "Test App"], ["n", 7], ["t", true], ["l", ["a"]]] }, good = make(o), read = (x) => PLIST.parse(x, true);
  assert.deepEqual([...read(good)], [["CFBundleExecut", "Test App"], ["n", 7], ["t", true], ["l", ["a"]]]);
  assert.throws(() => read(make({ map: [["a", "x"], ["a", "y"]] })), Error, "two answers");
  assert.throws(() => read(make({ map: [["a", "x\0y"]] })), Error, "a zero in a text"); assert.throws(() => read(make({ map: [[7, "x"]] })), Error, "a number for a name");
  const loop = Buffer.from(good); loop[loop.indexOf(Buffer.from([0xa1])) + 1] = 0;
  assert.throws(() => read(loop), Error, "a list that holds itself");
  for (let cut = 1; cut < good.length; cut++) assert.throws(() => read(good.subarray(0, -cut)), Error, "cut by " + cut);
  for (let i = 0; i < good.length; i++) for (const x of [1, 0x80, 0xff]) try { assert.ok(read(flip(good, i, x)) !== undefined); } catch (e) { assert.ok(e instanceof Error); }
});
test("an app that isn't there, or that can't be read, doesn't hide the rest", async () => {
  let f = await facts(dmg(hfs({ "Aria.pkg": Buffer.from("x") })));
  assert.deepEqual([f.apps, f.top[0].kind], [[], "installer"]);
  f = await facts(dmg(hfs({ "Bad.app": { Contents: {} }, "Test App.app": signed(), Folder: { "Deep.app": signed() } })));
  assert.deepEqual(f.apps.map((a) => [a.title, a.where, !!a.bad]), [["Bad", [], true], ["Test App", [], false], ["Deep", ["Folder"], false]]);
  assert.match(f.apps[0].bad, /^This app is damaged or built in an unusual way, so this page can’t read it\.$/);
  const many = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`App ${i}.app`, { Contents: {} }]));
  f = await facts(dmg(hfs(many)));
  assert.deepEqual([f.apps.length, f.more.length], [5, 4]);
  f = await facts(image(signed({ main: Buffer.from("#!/bin/sh\necho hi\n") })));
  assert.deepEqual([f.apps[0].script, f.apps[0].bad, (await DMGCORE.sign(f, f.apps[0])).state], [true, null, "unchecked"]);
  assert.equal((await facts(image(signed({ main: program({ type: 6 }) })))).apps[0].bad !== null, true, "a part of a program, not a program");
});
test("the parts of a disk, in both kinds of list", async () => {
  const h = hfs({ "Test App.app": signed() });
  assert.equal(await calm(dmg(gpt([{ disk: h }]))), "unchanged");
  assert.match(await sentence(dmg(gpt([]))), /has no files that a Mac would show/);
});

test("a name from a file is shown without the letters that can't be seen", () => {
  const { clean } = globalThis.SIGNCORE;
  assert.equal(clean("Fire\u00adfox\u{e0041}\u{e007f}\u202e\u200b\u3164"), "Firefox");
  assert.equal(clean("\u00ad\u{e0020}"), "");
  assert.equal(clean("Café 👩‍💻 写真"), "Café 👩‍💻 写真");
});
