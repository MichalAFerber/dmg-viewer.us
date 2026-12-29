/* disk-core: finds the files on a Mac disk image (.dmg) without opening it. No DOM, no
   libraries, no network. sign-core.js, unpack-core.js, and plist-core.js must load first.

   Three layers: the image, which holds a disk in packed pieces; the disk, which is divided
   into parts; and the file system in one of the parts, HFS+ or APFS.

   The image is treated as hostile. It is read in slices, never whole; every size, count, and
   place it claims is checked or capped. An image can be built so that a Mac and this page
   see different files, to hide something from the page. So every layer is read only in the one
   form that real tools write, measured on 46 public images and on images made with macOS. In
   a tree of records, every record must be in order and in its place, because a Mac finds a
   record by that order. Anything else is refused. It is never guessed at. Before loosening a
   check, find the real image that needs it.

   DISK.open(blob) -> { signed, koly, volume }, where volume is
     { format, name, list(id), child(id, name), file(entry), target(entry), apps } */
(function (root) {
  "use strict";
  var C = root.SIGNCORE, U = root.UNPACK, need = C.need, view = C.view, hex = C.hex, same = C.same;
  var MB = 1 << 20;
  var CAP = { plist: 8 * MB, tables: 256, pieces: 2000000, piece: 2 * MB, kept: 48 * MB, work: 8192 * MB, parts: 64, tree: 64 * MB, depth: 12, folder: 100000, extents: 200000, packed: 1024 * MB, checkpoint: 16384, map: 2000000, apps: 1000 };

  // A sentence the visitor can read. Any other error gets a general one from the page.
  function refuse(sentence){ var e = new Error(sentence); e.say = sentence; throw e; }
  var NOT = "This isn’t a Mac disk image, or the file was cut short.";
  var ODD = "This disk image is damaged or built in an unusual way, so this page can’t read it.";
  var SPARSE = "This is a sparse disk image, the kind that grows as files are added. This page reads only ordinary ones.";
  var MANY = "This disk image holds more than one disk. This page reads only images with one.";
  function odd(ok){ if (!ok) refuse(ODD); }

  function ascii(u, p, n){ return String.fromCharCode.apply(null, u.subarray(p, p + n)); }
  // Eight bytes as a number. None that this page can use is over 2^53.
  function big(d, p, little){
    var hi = d.getUint32(p + (little ? 4 : 0), little), lo = d.getUint32(p + (little ? 0 : 4), little);
    need(hi < 0x200000, "a number is too big");
    return hi * 4294967296 + lo;
  }
  function zeros(u){ return !u.some(function (b){ return b !== 0; }); }

  // ---------- The image ----------
  // `live`, if there is one, throws when nobody waits for the answer anymore.
  async function open(blob, live){
    if (blob.size < 1024) refuse(NOT);
    var head = await C.read(blob, 0, 512), tail = await C.read(blob, blob.size - 512, 512);
    if (ascii(head, 0, 8) === "encrcdsa" || ascii(tail, 504, 8) === "cdsaencr") refuse("This disk image is locked with a password. This page can’t open it.");
    if (ascii(head, 0, 4) === "sprs" || ascii(head, 0, 4) === "shdw") refuse(SPARSE);
    odd(ascii(head, 0, 4) !== "koly");                               // a Mac takes the last block from the start, if one is there
    var out = { signed: null, koly: tail, volume: null }, disk;
    if (ascii(tail, 0, 4) === "koly") disk = await image(blob, tail, out);
    else disk = { size: blob.size - blob.size % 512, read: function (at, n){ return C.read(blob, at, n); }, raw: true };
    var read = disk.read;
    if (live) disk.read = async function (at, n){ live(); return read(at, n); };
    out.volume = await parts(disk);
    return out;
  }

  // The last 512 bytes say where the list of pieces is, and the signature of the image.
  async function image(blob, tail, out){
    var d = view(tail), end = blob.size - 512;
    if (big(d, 16) || d.getUint32(60) > 1 || d.getUint32(56) > 1) refuse("This disk image was split into several files. This page can’t put them together.");
    var data = big(d, 32), at = big(d, 216), size = big(d, 224), sign = big(d, 296), signSize = big(d, 304), last = at + size;
    odd(d.getUint32(4) === 4 && d.getUint32(8) === 512 && d.getUint32(12) === 1 && !big(d, 24) && !big(d, 40) && !big(d, 48));
    odd(size && size <= CAP.plist && at === data && last <= end && zeros(tail.subarray(232, 296)) && zeros(tail.subarray(312, 352)) && zeros(tail.subarray(500)));
    if (sign || signSize){
      odd(sign === last && sign + signSize === end);
      out.signed = { at: sign, size: signSize };
    } else odd(end - last < 4096 && zeros(await C.read(blob, last, end - last)));

    var list, tables, pieces = [], next = 0;
    try { list = root.PLIST.parse(await C.read(blob, at, size)).get("resource-fork").get("blkx"); need(list.length && list.length <= CAP.tables, "too many tables"); }
    catch (e){ refuse(ODD); }
    tables = list.map(function (x){ var u = root.PLIST.bytes(x.get("Data")), v = view(u); odd(u.length >= 244 && ascii(u, 0, 4) === "mish"); return { u: u, v: v, first: big(v, 8) }; });
    tables.sort(function (a, b){ return a.first - b.first; });
    // Every sector of the disk must be in one piece, and in no more than one.
    tables.forEach(function (t){
      var v = t.v, count = v.getUint32(200), start = next, total = big(v, 16);
      odd(v.getUint32(4) === 1 && t.first === start && !big(v, 24) && count >= 1 && t.u.length === 204 + count * 40 && pieces.length + count <= CAP.pieces);
      for (var i = 0; i < count; i++){
        var p = 204 + i * 40, kind = v.getUint32(p), from = big(v, p + 8), n = big(v, p + 16), place = big(v, p + 24), len = big(v, p + 32);
        if (kind === 0x7ffffffe){ odd(!n && !len); continue; }       // a note, in old images
        odd(from === next - start);
        if (kind === 0xffffffff){ odd(i === count - 1 && !n && from === total); break; }
        odd(i < count - 1);
        if (!n && kind === 2) continue;                            // what hdiutil writes at the end of an image it did not pack
        odd(n);
        if (kind !== 0 && kind !== 2){
          odd(place + len <= data && (kind === 1 ? len === n * 512 : kind >= 0x80000004 && kind <= 0x80000008 && n * 512 <= CAP.piece && len <= 2 * CAP.piece));
        }
        pieces.push({ from: next * 512, size: n * 512, kind: kind, at: place, len: len });
        next += n;
      }
    });
    odd(next === big(d, 492));

    // A small file can ask for the same pieces again and again. Real images need less than one pass.
    var total = pieces.reduce(function (n, x){ return x.kind > 2 ? n + x.size : n; }, 0), work = Math.min(CAP.work, 4 * total + 4 * CAP.kept);
    var kept = new Map(), keep = 0, HOW = { 0x80000004: U.adc, 0x80000005: U.zlib, 0x80000006: U.bzip2, 0x80000007: U.lzfse, 0x80000008: U.xz };
    async function piece(x){
      var u = kept.get(x);
      if (u){ kept.delete(x); kept.set(x, u); return u; }
      need((work -= x.size) >= 0, "too much to unpack");
      try { u = await HOW[x.kind](await C.read(blob, x.at, x.len), x.size); }
      catch (e){ if (e.name === "NotReadableError") throw e; refuse("Part of this disk image is damaged, so this page can’t read it. Download it again."); }
      kept.set(x, u); keep += u.length;
      for (var old of kept.keys()){ if (keep <= CAP.kept) break; keep -= kept.get(old).length; kept.delete(old); }
      return u;
    }
    return { size: next * 512, read: async function (at, n){
      need(at >= 0 && n >= 0 && at + n <= next * 512, "a place outside the disk");
      var out = new Uint8Array(n), lo = 0, hi = pieces.length - 1, q = 0;
      while (lo < hi){ var mid = lo + hi + 1 >> 1; if (pieces[mid].from <= at) lo = mid; else hi = mid - 1; }
      for (; q < n; lo++){
        var x = pieces[lo], skip = at + q - x.from, take = Math.min(x.size - skip, n - q);
        if (x.kind === 1) out.set(await C.read(blob, x.at + skip, take), q);
        else if (x.kind & 0x80000000) out.set((await piece(x)).subarray(skip, skip + take), q);
        q += take;
      }
      return out;
    } };
  }

  // ---------- The parts of the disk ----------
  // Exactly one part may hold files. A Mac opens every one it finds.
  async function parts(disk){
    if (disk.size < 65536) refuse(disk.raw ? NOT : ODD);
    var u = await disk.read(0, 36864), d = view(u), gpt = ascii(u, 512, 8) === "EFI PART", old = d.getUint16(0) === 0x4552, bare = system(u);
    if (gpt || old || bare) odd(gpt + old + !!bare === 1);
    // The oldest list of parts, from PCs, can stand in front of a disk. A Mac would go by it.
    if (gpt) odd(zeros(u.subarray(0, 446))); else odd(u[510] !== 0x55 || u[511] !== 0xaa);
    if (/^(CD001|BEA01)$/.test(ascii(u, 32769, 5)) || !gpt && !old && d.getUint16(1024) === 0x4244) refuse("This disk image uses an old kind of file system. This page reads only HFS+ and APFS.");
    if (bare) return bare({ size: disk.size, read: disk.read });
    if (!gpt && !old) refuse(disk.raw ? NOT : "This disk image uses a file system this page doesn’t know. It reads only HFS+ and APFS.");
    var list = gpt ? await guid(disk, u) : await map(disk, d), files = [], end = 0;
    list.sort(function (a, b){ return a.at - b.at; }).forEach(function (x){
      odd(x.size > 0 && x.at >= end && x.at + x.size <= disk.size);
      end = x.at + x.size;
      if (x.files) files.push(x);
    });
    if (files.length > 1) refuse(MANY);
    if (!files.length) refuse("This disk image has no files that a Mac would show.");
    var part = files[0], inner = { size: part.size, read: function (at, n){ need(at >= 0 && at + n <= part.size, "a place outside the disk"); return disk.read(part.at + at, n); } };
    odd(part.size >= 65536);
    var kind = system(await inner.read(0, 36864));
    odd(kind);
    return kind(inner);
  }
  function system(u){
    var h = view(u).getUint16(1024), plus = h === 0x482b || h === 0x4858, apfs = ascii(u, 32, 4) === "NXSB";
    odd(!(plus && apfs));
    return plus ? hfs : apfs ? container : null;
  }
  // The newer list of parts. It is there twice, at the start and at the end, and both must agree.
  var EMPTY = "00000000000000000000000000000000", KNOWN = new Map([["005346480000aa11aa1100306543ecac", true], ["ef57347c0000aa11aa1100306543ecac", true], ["28732ac11ff8d211ba4b00a0c93ec93b", false]]);
  async function guid(disk, u){
    async function header(at){
      var h = (await disk.read(at, 512)).slice(), v = view(h), sum = v.getUint32(16, true);
      odd(ascii(h, 0, 8) === "EFI PART" && v.getUint32(8, true) === 65536 && v.getUint32(12, true) === 92 && big(v, 24, true) * 512 === at && v.getUint32(80, true) === 128 && v.getUint32(84, true) === 128);
      v.setUint32(16, 0);
      odd(U.crc32(h.subarray(0, 92)) === sum);
      var table = await disk.read(big(v, 72, true) * 512, 16384);
      odd(U.crc32(table) === v.getUint32(88, true));
      return { v: v, table: table, same: hex(h.subarray(40, 72)) + hex(h.subarray(80, 92)) };
    }
    odd(u[510] === 0x55 && u[511] === 0xaa && u[450] === 0xee && zeros(u.subarray(462, 510)));
    var one = await header(512), other = big(one.v, 32, true) * 512, two = await header(other), out = [];
    odd(one.same === two.same && big(two.v, 32, true) === 1 && other + 512 <= disk.size);
    for (var i = 0; i < 16384; i += 128){
      var kind = hex(one.table.subarray(i, i + 16)), v = view(one.table), from = big(v, i + 32, true), to = big(v, i + 40, true);
      if (kind === EMPTY){ odd(!from && !to); continue; }
      if (!KNOWN.has(kind)) refuse(MANY);
      out.push({ at: from * 512, size: (to - from + 1) * 512, files: KNOWN.get(kind) });
    }
    return out;
  }
  // The older list of parts. Images made for discs too have it twice, in blocks of two sizes,
  // and both must agree.
  async function map(disk, d){
    var unit = d.getUint16(2), one = await rows(disk, 512);
    odd(unit === 512 || unit === 2048);
    if (unit === 2048) odd(places(one) === places(await rows(disk, 2048)));
    return one;
  }
  function places(list){ return JSON.stringify(list.filter(function (x){ return x.files; })); }
  async function rows(disk, unit){
    var first = view(await disk.read(unit, 512)), count = first.getUint32(4), out = [];
    odd(first.getUint16(0) === 0x504d && count >= 1 && count <= CAP.parts);
    var u = await disk.read(unit, count * unit), v = view(u);
    for (var i = 0; i < count; i++){
      var p = i * unit, kind = ascii(u, p + 48, 32).replace(/\0[^]*$/, "");
      odd(v.getUint16(p) === 0x504d && v.getUint32(p + 4) === count);
      if (!/^Apple_(partition_map|Free|Driver\w*|Patches|HFSX?)$/.test(kind)) refuse(MANY);
      if (v.getUint32(p + 12)) out.push({ at: v.getUint32(p + 8) * unit, size: v.getUint32(p + 12) * unit, files: /HFS/.test(kind) });
    }
    return out;
  }

  // ---------- Names ----------
  // Two names that a Mac may take for one: big and small letters, and accents written two ways.
  function fold(name){ return name.normalize("NFD").toUpperCase().toLowerCase().normalize("NFD").replace(/[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g, ""); }
  // The one entry with this name, exactly as written, or null. A second one that differs only
  // by the size of a letter could be the one a Mac opens, so it isn't allowed.
  function pick(list, name){
    var like = list.filter(function (x){ return fold(x.name) === fold(name); });
    if (like.length > 1 || like.length && like[0].name !== name) refuse(ODD);
    return like[0] || null;
  }
  // Finds each app by its name, wherever it is, unless it is a part of another.
  function outer(folders, top){
    var apps = [], isApp = /\.app$/i;
    folders.forEach(function (x, id){
      if (!isApp.test(x.name)) return;
      var at = x.parent, path = [], n = 0, ids = [id];
      while (at !== top){
        var up = folders.get(at);
        if (!up || ++n > 200) return;                                // in no folder a Mac shows
        if (isApp.test(up.name)) return;
        path.unshift(up.name); ids.unshift(at); at = up.parent;
      }
      need(apps.length < CAP.apps, "too many apps");
      apps.push({ id: id, name: x.name, path: path, ids: ids });
    });
    return apps.sort(function (a, b){ return a.path.length - b.path.length || (a.name < b.name ? -1 : 1); });
  }

  // ---------- Files ----------
  // A file from its runs of blocks: [first block, count], where a first block of -1 is a hole.
  function stream(disk, unit, runs, size){
    var starts = [], at = 0;
    runs.forEach(function (r){ starts.push(at); at += r[1] * unit; });
    need(at >= size, "a file is shorter than it says");
    return { size: size, read: async function (from, n){
      need(from >= 0 && n >= 0 && from + n <= size, "a place outside the file");
      var out = new Uint8Array(n), lo = 0, hi = runs.length - 1, q = 0;
      while (lo < hi){ var mid = lo + hi + 1 >> 1; if (starts[mid] <= from) lo = mid; else hi = mid - 1; }
      for (; q < n; lo++){
        var skip = from + q - starts[lo], take = Math.min(runs[lo][1] * unit - skip, n - q);
        if (runs[lo][0] >= 0) out.set(await disk.read(runs[lo][0] * unit + skip, take), q);
        q += take;
      }
      return out;
    } };
  }
  function bytes(u){ return { size: u.length, read: async function (at, n){ need(at >= 0 && at + n <= u.length, "a place outside the file"); return u.slice(at, at + n); } }; }
  // A file that the file system keeps packed. `head` says how, and holds it if it is small;
  // `fork` holds it if not, in pieces of 64 KB.
  async function unpacked(head, fork){
    var d = view(head), kind, size, part = 65536, table = [], i, n;
    need(head.length >= 16 && d.getUint32(0, true) === 0x636d7066, "packed in an unknown way");
    kind = d.getUint32(4, true); size = big(d, 8, true);
    need(size <= CAP.packed, "a packed file is too big");
    var how = { 3: "zlib", 4: "zlib", 7: "lzvn", 8: "lzvn", 11: "lzfse", 12: "lzfse" }[kind];
    need(how, "packed in an unknown way");
    async function one(u, n){
      need(u.length, "a piece is missing");
      if (how === "zlib" ? (u[0] & 15) === 15 : how === "lzvn" ? u[0] === 6 : u[0] === 0xff){ need(u.length === n + 1, "a piece has the wrong size"); return u.subarray(1); }
      if (how !== "lzvn") return U[how](u, n);
      var out = new Uint8Array(n);
      U.lzvn(u, 0, u.length, out, 0, n);
      return out;
    }
    if (kind & 1) need(size <= part, "a packed file is too big");
    if (kind & 1) return bytes(size ? await one(head.subarray(16), size) : new Uint8Array(0));
    need(fork, "a piece is missing");
    n = Math.ceil(size / part);
    if (how === "zlib"){
      var top = view(await fork.read(0, 8)), at = top.getUint32(0);
      need(at === 256, "a bad list of pieces");
      var list = view(await fork.read(at + 4, 4 + n * 8));
      need(list.getUint32(0, true) === n, "a bad list of pieces");
      for (i = 0; i < n; i++) table.push([at + 4 + list.getUint32(4 + i * 8, true), list.getUint32(8 + i * 8, true)]);
    } else {
      var row = view(await fork.read(0, (n + 1) * 4));
      need(row.getUint32(0, true) === (n + 1) * 4, "a bad list of pieces");
      for (i = 0; i < n; i++) table.push([row.getUint32(i * 4, true), row.getUint32(i * 4 + 4, true) - row.getUint32(i * 4, true)]);
    }
    need(!table.some(function (x){ return x[1] < 1 || x[1] > part * 2; }), "a bad list of pieces");
    var last = -1, held = null;
    return { size: size, read: async function (from, len){
      need(from >= 0 && len >= 0 && from + len <= size, "a place outside the file");
      var out = new Uint8Array(len), q = 0;
      while (q < len){
        var k = Math.floor((from + q) / part), skip = from + q - k * part;
        if (k !== last){ held = await one(await fork.read(table[k][0], table[k][1]), Math.min(part, size - k * part)); last = k; }
        var take = Math.min(held.length - skip, len - q);
        out.set(held.subarray(skip, skip + take), q); q += take;
      }
      return out;
    } };
  }
  function count(size, state){ state.read += size; need(state.read <= CAP.tree, "too many files"); }

  // ---------- HFS+ ----------
  async function hfs(disk){
    var u = await disk.read(1024, 512), d = view(u), plus = d.getUint16(0) === 0x482b, unit = d.getUint32(40), total = d.getUint32(44), state = { read: 0 };
    var flags = d.getUint32(4);
    odd(zeros(await disk.read(0, 1024)));                            // no sign of another file system in front
    odd(d.getUint16(2) === (plus ? 4 : 5) && unit >= 512 && unit <= MB && !(unit & unit - 1) && total * unit <= disk.size);
    odd(flags & 0x100 && !(flags & 0x800));                          // it was put away properly
    if (flags & 0x2000){                                             // and there is nothing left to finish
      var info = view(await disk.read(d.getUint32(12) * unit, 52)), kind = info.getUint32(0);
      odd(kind & 1);
      if (!(kind & 4)){
        var log = await disk.read(big(info, 36), 24), little = log[0] === 0x78;
        odd(ascii(log, 0, 4) === (little ? "xLNJ" : "JNLx") && view(log).getUint32(4, little) === 0x12345678 && big(view(log), 8, little) === big(view(log), 16, little));
      }
    }
    function runs(v, p){
      var out = [], end = false;
      for (var i = 0; i < 8; i++){
        var at = v.getUint32(p + 16 + i * 8), n = v.getUint32(p + 20 + i * 8);
        if (!n){ odd(!at); end = true; continue; }
        odd(!end && at + n <= total);
        out.push([at, n]);
      }
      return out;
    }
    function sum(list){ return list.reduce(function (n, r){ return n + r[1]; }, 0); }
    async function fork(v, p, id, which){
      var size = big(v, p), blocks = v.getUint32(p + 12), list = runs(v, p), have = sum(list);
      if (have < blocks){
        odd(list.length === 8 && spill);
        for (var r of await spill.all(id)){
          if (r.key[2] !== which) continue;
          odd(r.key[3] === have && r.data === 64);
          var more = runs(view(r.node), r.at - 16);
          more.forEach(function (x){ list.push(x); }); have += sum(more);
          odd(more.length && list.length <= CAP.extents);
        }
      }
      odd(have === blocks && blocks * unit >= size);
      return stream(disk, unit, list, size);
    }
    var spill = null;
    spill = await tree(await fork(d, 192, 3, 0), 10, function (n, p, len){ odd(len === 10); return [view(n).getUint32(p + 4), 0, n[p + 2], view(n).getUint32(p + 8)]; }, state);
    var binary = false, ids = new Set(), folders = new Map(), top = null;
    var names = await tree(await fork(d, 272, 4, 0), 516, function (n, p, len, head){
      var v = view(n), size = v.getUint16(p + 6);
      odd(len === 6 + size * 2 && size <= 255);
      if (head) binary = head.getUint8(51) === 0xbc;
      return [v.getUint32(p + 2), 0, 0, 0, new TextDecoder("utf-16be", { ignoreBOM: true }).decode(n.subarray(p + 8, p + 8 + size * 2))];
    }, state, function (r){
      var v = view(r.node), kind = v.getUint16(r.at);
      odd(kind >= 1 && kind <= 4 && r.data >= [0, 88, 248, 10, 10][kind] && (kind > 2) === (r.key[4] === ""));
      if (kind > 2) return;
      var id = v.getUint32(r.at + 8);
      odd(id && !ids.has(id));                                       // a Mac could take one for the other
      ids.add(id);
      if (id === 2) odd(kind === 1 && r.key[0] === 1), top = r.key[4];
      else if (kind === 1) folders.set(id, { parent: r.key[0], name: r.key[4] });
    });
    odd(top !== null && (plus ? !binary : true));
    var notes = big(d, 352) ? await tree(await fork(d, 352, 8, 0), 266, function (n, p){
      var v = view(n), size = v.getUint16(p + 12);
      return [v.getUint32(p + 4), 0, 0, v.getUint32(p + 8), new TextDecoder("utf-16be", { ignoreBOM: true }).decode(n.subarray(p + 14, p + 14 + size * 2))];
    }, state) : null;

    async function list(id){
      var out = [], before = null;
      for (var r of await names.all(id)){
        var v = view(r.node), p = r.at, kind = v.getUint16(p), name = r.key[4], mode = v.getUint16(p + 42) >> 12;
        if (kind > 2) continue;
        odd(before === null || (binary ? before < name : order(before, name) < 0));
        before = name;
        if (id === 2 && /^(\0\0\0\0HFS\+ Private Data|\.HFS\+ Private Directory Data\r|\.journal|\.journal_info_block)$/.test(name)) continue;
        var tag = kind === 2 ? ascii(r.node, p + 48, 8) : "", e = { name: name, id: v.getUint32(p + 8), kind: "other", hidden: name[0] === "." || !!(v.getUint16(p + 56) & 0x4000), alias: kind === 2 && !!(v.getUint16(p + 56) & 0x8000), node: r.node, at: p, packed: !!(r.node[p + 41] & 0x20) };
        if (kind === 1) e.kind = mode === 4 || !mode ? "folder" : "other";
        else if (tag !== "hlnkhfs+" && tag !== "fdrpMACS") e.kind = mode === 10 ? "link" : mode === 8 || !mode ? "file" : "other";
        out.push(e);
        need(out.length <= CAP.folder, "too many files");
      }
      return out;
    }
    async function note(id, name){
      for (var r of notes ? await notes.all(id) : []){
        if (r.key[4] !== name) continue;
        var v = view(r.node), size = v.getUint32(r.at + 12);
        need(!r.key[3] && v.getUint32(r.at) === 16 && 16 + size <= r.data, "kept in an unknown way");
        return r.node.subarray(r.at + 16, r.at + 16 + size);
      }
      return null;
    }
    return volume({ format: "HFS+", name: top, top: 2, folders: folders, list: list, file: async function (e){
      var v = view(e.node), data = await fork(v, e.at + 88, e.id, 0), head = await note(e.id, "com.apple.decmpfs");
      odd(!!head === e.packed);
      if (!head) return data;
      odd(!data.size);
      return unpacked(head, await fork(v, e.at + 168, e.id, 255));
    } });
  }
  // The order HFS+ keeps names in.
  function order(a, b){
    function key(s){ return s.replace(/[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g, "").replace(/[^]/g, function (c){ var x = c.toLowerCase(); return x.length === 1 ? x : c; }).replace(/\0/g, "\uffff"); }
    a = key(a); b = key(b);
    return a < b ? -1 : a > b ? 1 : 0;
  }
  function compare(a, b){
    for (var i = 0; i < 4; i++) if (a[i] !== b[i]) return a[i] - b[i];
    if (a.length < 5 || a[4] === b[4]) return 0;
    // letters outside plain English have an order of their own, checked in list()
    return /^[\0-~]*$/.test(a[4] + b[4]) && order(a[4], b[4]) >= 0 && a[4] >= b[4] ? 1 : -1;
  }
  // Reads a whole tree once, to see that every record is where a search would look for it.
  // Then all(id) gives the records that start with this number.
  // `longest` is the longest key it may have.
  async function tree(file, longest, key, state, each){
    var head = await file.read(0, 512), h = view(head), size = h.getUint16(32), depth = h.getUint16(14), leaves = [], before = null, last = 0, records = 0, count2 = 0;
    var marks = h.getUint32(52);                                     // how a Mac steps from one record to the next
    odd(h.getUint16(34) === longest && marks & 2 && (longest < 516 || marks & 4));
    odd(size >= 512 && size <= 32768 && !(size & size - 1) && head[8] === 1 && !(file.size % size) && h.getUint32(36) === file.size / size && depth <= CAP.depth);
    if (depth) await walk(h.getUint32(16), depth, null, 0);
    else odd(!h.getUint32(16) && !h.getUint32(20));
    odd(records === h.getUint32(20) && last === h.getUint32(28) && (leaves.length ? leaves[0].at : 0) === h.getUint32(24));
    return { all: async function (id){
      var out = [], lo = 0, hi = leaves.length - 1;
      while (lo < hi){ var mid = lo + hi >> 1; if (leaves[mid].last < id) lo = mid + 1; else hi = mid; }
      for (; lo < leaves.length && leaves[lo].first <= id; lo++) read(await file.read(leaves[lo].at * size, size), 1).forEach(function (r){ if (r.key[0] === id) out.push(r); });
      return out;
    } };
    function read(n, height){
      var v = view(n), many = v.getUint16(10), out = [], at = 14;
      odd(v.getInt8(8) === (height === 1 ? -1 : 0) && n[9] === height && many && many * 2 + 16 <= size);
      for (var i = 0; i < many; i++){
        var p = v.getUint16(size - 2 - i * 2), end = v.getUint16(size - 4 - i * 2);
        odd(p === at && end > p + 2 && end <= size - 2 - many * 2);
        at = end;
        var len = v.getUint16(p), from = p + 2 + len + (len & 1);
        odd(len >= 6 && from < end);
        out.push({ key: key(n, p, len, h), node: n, at: from, data: end - from });
      }
      return out;
    }
    async function walk(at, height, floor){
      count(size, state);
      odd(at && ++count2 <= file.size / size && height >= 1);
      var n = await file.read(at * size, size), v = view(n), list = read(n, height);
      odd(!floor || floor.every(function (x, i){ return x === list[0].key[i]; }));   // an index says how each of its nodes starts
      if (height > 1){
        for (var i = 0; i < list.length; i++){
          odd(list[i].data === 4 && (!i || compare(list[i - 1].key, list[i].key) < 0));
          if (before) odd(compare(before, list[i].key) < 0);
          await walk(v.getUint32(list[i].at), height - 1, list[i].key);
        }
        return;
      }
      odd(v.getUint32(4) === last && (!last || leaves[leaves.length - 1].next === at));
      list.forEach(function (r){ odd(!before || compare(before, r.key) < 0); before = r.key; records++; if (each) each(r); });
      leaves.push({ at: at, first: list[0].key[0], last: before[0], next: v.getUint32(0) }); last = at;
    }
  }

  // ---------- APFS ----------
  // The sum that every block carries of itself.
  function sums(u){
    var a = 0, b = 0, v = view(u), m = 4294967295;
    for (var i = 8; i < u.length; i += 4){ a = (a + v.getUint32(i, true)) % m; b = (b + a) % m; }
    var lo = m - (a + b) % m, hi = m - (a + lo) % m;
    return v.getUint32(0, true) === lo && v.getUint32(4, true) === hi;
  }
  // How long the key of each kind of record is. Names and notes have keys of any length.
  var LONG = new Map([[3, 8], [5, 16], [6, 8], [7, 8], [8, 16], [10, 8], [12, 8]]);
  async function container(disk){
    var UNIT = 4096, state = { read: 0 };
    async function block(at, kind, id){
      count(UNIT, state);
      odd(at > 0 && (at + 1) * UNIT <= disk.size);
      var u = await disk.read(at * UNIT, UNIT), v = view(u);
      odd(sums(u) && kind.indexOf(v.getUint32(24, true)) >= 0 && (id == null || big(v, 8, true) === id));
      return u;
    }
    var u = await disk.read(0, UNIT), d = view(u);
    odd(d.getUint32(36, true) === UNIT && sums(u));
    // The state of the disk is written in a ring of blocks. The newest good one counts.
    var many = d.getUint32(104, true), base = big(d, 112, true), best = null, last = -1;
    odd(many >= 1 && many <= CAP.checkpoint && (base + many) * UNIT <= disk.size);
    for (var i = 0; i < many; i++){
      var x = await disk.read((base + i) * UNIT, UNIT), v = view(x);
      if (ascii(x, 32, 4) !== "NXSB" || !sums(x)) continue;
      var xid = big(v, 16, true);
      odd(xid !== last && v.getUint32(24, true) === 0x80000001 && hex(x.subarray(72, 88)) === hex(u.subarray(72, 88)));
      if (xid > last){ last = xid; best = x; }
    }
    // Put away properly: the first block is a copy, but for its sum and some counters.
    odd(best && same(best.subarray(8, 984), u.subarray(8, 984)) && same(best.subarray(1240), u.subarray(1240)));
    var s = view(best);
    await finished();
    odd(s.getUint32(36, true) === UNIT && big(s, 40, true) * UNIT <= disk.size && big(s, 64, true) === 2 && s.getUint32(104, true) === many && big(s, 112, true) === base);
    odd(zeros(best.subarray(1240, 1256)) && zeros(best.subarray(1280, 1296)) && zeros(best.subarray(1352, 1384)));
    var ids = [];
    for (i = 0; i < 100; i++) if (big(s, 184 + i * 8, true)) ids.push(big(s, 184 + i * 8, true));
    if (!ids.length) refuse("This disk image has no files that a Mac would show.");
    if (ids.length > 1) refuse(MANY);
    var where = await objects(big(s, 160, true), last), a = await block(await where(ids[0]), [13], ids[0]), w = view(a);
    odd(ascii(a, 32, 4) === "APSB");
    var flags = big(w, 264, true), kind = big(w, 56, true);
    if (!(flags & 1) || !zeros(best.subarray(1296, 1312))) refuse("The files in this disk image are locked with a password. This page can’t open them.");
    odd(!(kind & ~11) && kind < 16 && !big(w, 160, true) && !big(w, 168, true) && !big(w, 968, true) && !w.getUint16(964, true) && w.getUint32(116, true) === 2);
    where = await objects(big(w, 128, true), last);
    var hashed = !!(kind & 9), caseless = !!(kind & 1), folders = new Map(), modes = new Map(), links = [], leaves = [], before = null, records = 0;

    // A state counts only if it was written to the end. If not, a Mac goes back to the one before,
    // with other files. So each block that belongs to this state must be there, and whole.
    async function finished(){
      var first = s.getUint32(136, true), n = s.getUint32(140, true), data = big(s, 120, true), size = s.getUint32(108, true), seen = 0;
      odd(n >= 2 && n <= many && first < many && same(await disk.read((base + (first + n - 1) % many) * UNIT, UNIT), best) && big(s, 96, true) === last + 1 && size <= CAP.checkpoint);
      for (var i = 0; i < n - 1; i++){
        var at = base + (first + i) % many, map = view(await block(at, [0x4000000c], at)), rows = map.getUint32(36, true);
        odd(big(map, 16, true) === last && map.getUint32(32, true) === +(i === n - 2) && rows && 40 + rows * 40 <= UNIT);
        for (var k = 40; k < 40 + rows * 40; k += 40){
          var kind = map.getUint32(k, true), long = map.getUint32(k + 8, true), id = big(map, k + 24, true), from = big(map, k + 32, true);
          odd(long >= UNIT && long <= MB && !(long % UNIT) && from >= data && from + long / UNIT <= data + size);
          count(long, state);
          var x = await disk.read(from * UNIT, long), d = view(x);
          odd(sums(x) && d.getUint32(24, true) === kind && d.getUint32(28, true) === map.getUint32(k + 4, true) && big(d, 8, true) === id && big(d, 16, true) === last);
          // the map of free space, which a Mac reads first
          if (id === big(s, 152, true)){ odd(kind === 0x80000005 && d.getUint32(32, true) === UNIT && d.getUint32(36, true) === 32768 && big(d, 48, true) === big(s, 40, true)); seen++; }
        }
      }
      odd(seen === 1);
    }
    // Which block holds the object with this number, now.
    async function objects(at, newest){
      var u = await block(at, [0x4000000b], at), v = view(u), found = new Map(), prior = null, n = 0;
      odd(!big(v, 72, true) && !big(v, 80, true));
      var top = big(v, 48, true), info = await walk(top, null, null, async function (id){ return id; }, 0x40000000, function (r){
        var k = view(r.node), id = big(k, r.k, true), x = big(k, r.k + 8, true);
        odd(r.klen === 16 && r.vlen === 16 && (!prior || prior[0] < id || prior[0] === id && prior[1] < x) && ++n <= CAP.map);
        odd(x <= newest);                                            // nothing can be from later
        prior = [id, x];
        found.set(id, k.getUint32(r.v, true) & 1 ? null : [k.getUint32(r.v, true) & 4 || k.getUint32(r.v + 4, true) !== UNIT ? 0 : big(k, r.v + 8, true), x]);
      }, function (r){ var k = view(r.node); return [big(k, r.k, true), big(k, r.k + 8, true)]; });
      odd(info === n);
      return async function (id){                                    // the block says itself what it is, and when it's from
        var x = found.get(id);
        odd(x && x[0] > 0 && (x[0] + 1) * UNIT <= disk.size && big(view(await disk.read(x[0] * UNIT, 32)), 16, true) === x[1]);
        return x[0];
      };
    }
    // One node of a tree: its records, as places of keys and values.
    function read(u, isTop, level){
      var v = view(u), flags = v.getUint16(32, true), many = v.getUint32(36, true), toc = 56 + v.getUint16(40, true), keys = toc + v.getUint16(42, true), end = isTop ? UNIT - 40 : UNIT, fixed = !!(flags & 4), out = [];
      odd((flags & 1) === +isTop && !(flags & ~7) && !!(flags & 2) === !v.getUint16(34, true) && (level == null || v.getUint16(34, true) === level));
      odd(many && toc + many * (fixed ? 4 : 8) <= keys && keys <= end);
      for (var i = 0; i < many; i++){
        var p = toc + i * (fixed ? 4 : 8), k = v.getUint16(p, true), kl = fixed ? 16 : v.getUint16(p + 2, true), o = v.getUint16(p + (fixed ? 2 : 4), true), vl = !(flags & 2) ? 8 : fixed ? 16 : v.getUint16(p + 6, true);
        odd(o !== 65535 && keys + k + kl <= end && o <= end - keys && vl <= o && (fixed || v.getUint16(p + 6, true) === vl));
        out.push({ node: u, k: keys + k, klen: kl, v: end - o, vlen: vl });
      }
      return { list: out, level: v.getUint16(34, true) };
    }
    async function walk(id, level, floor, find, storage, each, key, deep){
      odd((deep || 0) < CAP.depth);
      var isTop = level == null, at = await find(id), u = await block(at, [storage + (isTop ? 2 : 3)], id), n = read(u, isTop, level), v = view(u);
      if (floor) odd(rank(floor, key(n.list[0])) <= 0);
      if (!n.level) n.list.forEach(function (r){ each(r, at); });
      else for (var i = 0; i < n.list.length; i++){
        var k = key(n.list[i]);
        if (i) odd(rank(key(n.list[i - 1]), k) < 0);
        if (before && storage === 0) odd(rank(before, k) < 0);
        await walk(big(v, n.list[i].v, true), n.level - 1, k, find, storage, each, key, (deep || 0) + 1);
      }
      if (isTop) odd(v.getUint32(UNIT - 36, true) === UNIT);
      return isTop ? big(v, UNIT - 16, true) : 0;
    }
    // The key of a record of files: number, kind, and what tells records of one kind apart.
    function key(r){
      var v = view(r.node), top = v.getUint32(r.k + 4, true), id = (top & 0xfffffff) * 4294967296 + v.getUint32(r.k, true), kind = top >>> 28, name = null, n = 0;
      odd(r.klen >= 8 && id < 9007199254740992);
      odd(kind === 4 || kind === 9 || r.klen === LONG.get(kind));
      if (kind === 9){
        odd(r.klen >= 13);
        var long = hashed ? v.getUint32(r.k + 8, true) & 1023 : v.getUint16(r.k + 8, true), from = hashed ? 12 : 10;
        if (hashed) n = v.getUint32(r.k + 8, true);
        odd(long >= 2 && r.klen === from + long && !r.node[r.k + from + long - 1]);
        name = r.node.subarray(r.k + from, r.k + from + long - 1);
      } else if (kind === 4){
        odd(r.klen >= 11 && r.klen === 10 + v.getUint16(r.k + 8, true) && !r.node[r.k + r.klen - 1]);
        name = r.node.subarray(r.k + 10, r.k + r.klen - 1);
      } else if (kind === 8){ odd(r.klen === 16); n = big(v, r.k + 8, true); }
      else if (r.klen >= 16) n = v.getUint32(r.k + 12, true) * 4294967296 + v.getUint32(r.k + 8, true);
      if (name) odd(!name.some(function (b){ return !b; }));
      return [id, kind, n, name];
    }
    function rank(a, b){
      for (var i = 0; i < Math.min(3, a.length); i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
      if (!a[3] || !b[3]) return 0;
      for (i = 0; i < a[3].length && i < b[3].length; i++) if (a[3][i] !== b[3][i]) return a[3][i] - b[3][i];
      return a[3].length - b[3].length;
    }
    function word(u){ return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(u); }
    var total = await walk(big(w, 136, true), null, null, where, 0, function (r, at){
      var k = key(r);
      odd(!before || rank(before, k) < 0);
      before = k; records++;
      if (!leaves.length || leaves[leaves.length - 1].at !== at) leaves.push({ at: at, first: k[0], last: k[0] });
      leaves[leaves.length - 1].last = k[0];
      // What a name stands for is said twice, and a Mac goes by the second one.
      if (k[1] === 3){ odd(r.vlen >= 92); modes.set(k[0], view(r.node).getUint16(r.v + 80, true) >> 12); }
      if (k[1] === 9){ odd(r.vlen >= 18); links.push([big(view(r.node), r.v, true), view(r.node).getUint16(r.v + 16, true)]); }
      if (k[1] === 9 && (view(r.node).getUint16(r.v + 16, true) & 15) === 4){
        var id = big(view(r.node), r.v, true);
        odd(!folders.has(id));
        folders.set(id, { parent: k[0], name: word(k[3]) });
      }
    }, key);
    odd(total === records && links.every(function (x){ return modes.get(x[0]) === x[1]; }));
    modes = links = null;
    async function all(id){
      var out = [], lo = 0, hi = leaves.length - 1;
      while (lo < hi){ var mid = lo + hi >> 1; if (leaves[mid].last < id) lo = mid + 1; else hi = mid; }
      for (; lo < leaves.length && leaves[lo].first <= id; lo++){
        var u = await disk.read(leaves[lo].at * UNIT, UNIT);
        read(u, !!(u[32] & 1)).list.forEach(function (r){ var k = key(r); if (k[0] === id) out.push({ key: k, node: r.node, v: r.v, vlen: r.vlen, d: view(r.node) }); });
      }
      return out;
    }
    async function inode(id){
      var list = await all(id), r = list.find(function (x){ return x.key[1] === 3; }), out = { data: 0, size: null, flags: 0, mode: 0, notes: list.filter(function (x){ return x.key[1] === 4; }) };
      odd(r && r.vlen >= 92);
      out.data = big(r.d, r.v + 8, true); out.flags = r.d.getUint32(r.v + 68, true); out.mode = r.d.getUint16(r.v + 80, true) >> 12;
      if (r.vlen > 92){
        var n = r.d.getUint16(r.v + 92, true), p = r.v + 96 + n * 4;
        for (var i = 0; i < n; i++){
          odd(r.v + 100 + i * 4 <= r.v + r.vlen);
          var kind = r.node[r.v + 96 + i * 4], size = r.d.getUint16(r.v + 98 + i * 4, true);
          odd(p + size <= r.v + r.vlen);
          if (kind === 8){ odd(size === 40 && out.size === null); out.size = big(r.d, p, true); }
          p += size + 7 & ~7;
        }
      }
      return out;
    }
    async function data(id, size){
      var runs = [], at = 0;
      if (size) for (var r of await all(id)){
        if (r.key[1] !== 8) continue;
        var len = big(r.d, r.v, true), from = big(r.d, r.v + 8, true);
        odd(r.vlen === 24 && r.key[2] === at && len && !(len % UNIT) && (from * UNIT + len <= disk.size) && runs.length < CAP.extents);
        runs.push([from || -1, len / UNIT]); at += len;
      }
      odd(at >= size);
      return stream(disk, UNIT, runs, size);
    }
    async function note(node, name){
      var r = node.notes.find(function (x){ return word(x.key[3]) === name; });
      if (!r) return null;
      var kind = r.d.getUint16(r.v, true) & 3, n = r.d.getUint16(r.v + 2, true);
      odd(r.vlen === 4 + n && (kind === 1 || kind === 2));
      if (kind === 2) return bytes(r.node.slice(r.v + 4, r.v + 4 + n));
      odd(n === 48);
      return data(big(r.d, r.v + 4, true), big(r.d, r.v + 12, true));
    }
    async function list(id){
      var out = [];
      for (var r of await all(id)){
        if (r.key[1] !== 9) continue;
        odd(r.vlen >= 18);
        var name = word(r.key[3]), kind = r.d.getUint16(r.v + 16, true) & 15;
        // a Mac finds a name by this number, which is made from the name
        if (hashed && /^[ -~]*$/.test(name)) odd(r.key[2] >>> 10 === crc(caseless ? name.toLowerCase() : name));
        out.push({ name: name, id: big(r.d, r.v, true), kind: kind === 4 ? "folder" : kind === 8 ? "file" : kind === 10 ? "link" : "other", hidden: name[0] === ".", alias: false });
        need(out.length <= CAP.folder, "too many files");
      }
      if (id === 2 && out.length <= 1000) for (var e of out) await marks(e);
      return out;
    }
    async function marks(e){                                         // what the Finder hides without a dot
      var node = await inode(e.id), info = await note(node, "com.apple.FinderInfo"), bits = info && info.size === 32 ? view(await info.read(0, 32)).getUint16(8) : 0;
      if (node.flags & 0x8000 || bits & 0x4000) e.hidden = true;
      if (e.kind === "file" && bits & 0x8000) e.alias = true;
    }
    return volume({ marks: marks, format: "APFS", name: word(a.subarray(704, 704 + Math.max(0, a.subarray(704, 960).indexOf(0)))), top: 2, folders: folders, list: list, file: async function (e){
      var node = await inode(e.id), head = await note(node, "com.apple.decmpfs");
      odd(node.mode === (e.kind === "link" ? 10 : 8) && !!head === !!(node.flags & 0x20) && !(node.flags & 0x40000000));   // the last: kept elsewhere
      if (e.kind === "link"){ var to = await note(node, "com.apple.fs.symlink"); odd(to); return to; }
      if (!head) return data(node.data, node.size || 0);
      odd(!node.size);
      return unpacked(await head.read(0, head.size), await note(node, "com.apple.ResourceFork"));
    } });
  }
  function crc(name){
    var c = -1;
    for (var i = 0; i < name.length * 4; i++){ c ^= i & 3 ? 0 : name.charCodeAt(i >> 2); for (var k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0x82f63b78 : 0); }
    return c & 0x3fffff;
  }

  // What the rest of the page uses, the same for both file systems.
  function volume(v){
    var seen = new Map();
    v.at = async function (id){
      if (!seen.has(id)) seen.set(id, await v.list(id));
      return seen.get(id);
    };
    // Whether the Finder hides an app, or a folder on the way to it.
    v.hides = async function (app){
      for (var i = 0, at = v.top; i < app.ids.length; at = app.ids[i++]){
        var e = (await v.at(at)).find(function (x){ return x.id === app.ids[i]; });
        odd(e);
        if (v.marks) await v.marks(e);
        if (e.hidden) return true;
      }
      return false;
    };
    v.child = async function (id, name){ return pick(await v.at(id), name); };
    v.target = async function (e){
      var f = await v.file(e);
      need(f.size <= 1024, "a link that is too long");
      return new TextDecoder().decode(await f.read(0, f.size)).replace(/\0+$/, "");
    };
    v.apps = outer(v.folders, v.top);
    return v;
  }

  root.DISK = { open: open, fold: fold, refuse: refuse, ODD: ODD, SPARSE: SPARSE, CAP: CAP };
})(typeof window !== "undefined" ? window : globalThis);
