/* dmg-core: reads the apps on a Mac disk image without running anything. No DOM, no libraries,
   no network. sign-core.js, unpack-core.js, plist-core.js, and disk-core.js must load first.

   An app is a folder. This reads its settings (Contents/Info.plist), its main program, and the
   code signature at the end of that program. The rest of the app is only as good as the list
   that the signature seals, and this page doesn't check that list file by file. The page says so.

   A folder and a program can be built so that a Mac and this page see different things. So both
   are read only in the one form that Apple's tools write, measured on 46 public images, and
   anything else is refused. Before loosening a check, find the real app that needs it.

   DMGCORE.open(blob) -> facts
   DMGCORE.sign(facts, app, progress) -> { state, trust, name, team, ticket }
     state "unchanged" is a promise about the main program, Info.plist, and entitlements only
   DMGCORE.image(facts, progress) -> the same, for the disk image itself */
(function (root) {
  "use strict";
  var C = root.SIGNCORE, D = root.DISK, P = root.PLIST, need = C.need, view = C.view, same = C.same, hex = C.hex;
  var MB = 1 << 20;
  var CAP = { apps: 5, plist: 4 * MB, slices: 8, commands: 4096, commandBytes: 4 * MB, signature: 16 * MB, blobs: 32, list: 32 * MB, ticket: MB, icon: 8 * MB, special: 16, nest: 32 };
  var ODD = "This app is damaged or built in an unusual way, so this page can’t read it.";
  function odd(ok){ if (!ok) D.refuse(ODD); }

  // Apple's own keys, which nobody can copy. Every name this page shows is checked back to one
  // of them. From https://www.apple.com/certificateauthority/: "Apple Root CA" for signatures,
  // and "Apple Root CA - G3" for notarization tickets.
  var ROOTS = {
    signing: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA5JGpCR+R2x5HUOsF7V55hC3rNqJXTFXsixmJ3vlLbPUHqyIwAugYPvhQCdN/QaiY+dHKZpwkaxHQo7vkGyrDH5WeegykR4tb1BY3M8vED03OFGnRyRly9V0O1X9fm/IlA7pVj01dDfFkNSMVSxVZHbOU9/acns9QusFYUGePCLQg98usLCBvcLY/ATCMt0PPD5098ytJKBrI/s61uQ7ZXhzWyz21Oq30Dw4AkguxIRYudNU8DdtiFqujcZJHU1XBry9Bs/j743DN5qNMRX4fTGtQlkGJxHRiCxCDQYczioGxMFjsWgQyjGizjx3eZXP/Z15lvEnYdp8zFGWhd5TJLQIDAQAB",
    ticket: "MHYwEAYHKoZIzj0CAQYFK4EEACIDYgAEmOkvPUBypO2TInKBExzdEJXxxaNOcdwUFtkO5aYFKndke19OONO7HES1f/UftjJiXcnphFtPME8RWgD9WFgMpfUPLE0HRxN12peXl28xXO0rnXsgO9i5VNlemaQ6UQox"
  };

  // ---------- The image and what is in it ----------
  async function open(blob, live){
    var disk = await D.open(blob, live), v = disk.volume, facts = { blob: blob, size: blob.size, signed: disk.signed, koly: disk.koly, volume: v, name: v.name, format: v.format, top: [], apps: [], more: [] };
    for (var e of await v.at(v.top)){
      var x = { name: e.name, kind: kind(e), hidden: e.hidden, to: "" };
      if (e.kind === "link") try { x.to = await v.target(e); } catch (err){ if (err.name === "NotReadableError") throw err; }
      facts.top.push(x);
    }
    // The apps that a visitor would see come first. A hidden one must not stand in for them.
    for (var h of v.apps) h.hidden = await v.hides(h);
    for (var a of v.apps.filter(function (x){ return !x.hidden; }).concat(v.apps.filter(function (x){ return x.hidden; }))){
      if (facts.apps.length === CAP.apps){ facts.more.push(a.name); continue; }
      var one = { title: a.name.replace(/\.app$/i, ""), where: a.path, hidden: a.hidden, bad: null };
      try { Object.assign(one, await app(v, a)); }
      catch (err){
        if (err.name === "NotReadableError") throw err;
        one.bad = err.say && err.say !== D.ODD ? err.say : ODD;
      }
      facts.apps.push(one);
    }
    return facts;
  }
  function kind(e){
    if (e.kind === "folder") return /\.app$/i.test(e.name) ? "app" : /\.m?pkg$/i.test(e.name) ? "installer" : "folder";
    if (e.kind === "link" || e.alias) return "shortcut";
    if (e.kind === "file") return /\.m?pkg$/i.test(e.name) ? "installer" : /\.(command|tool|terminal|sh|scpt|applescript)$/i.test(e.name) ? "script" : "file";
    return "other";
  }

  // ---------- One app ----------
  async function app(v, a){
    var out = { info: null, program: null, icon: "", ticket: null, asks: [], seal: null, list: null };
    // The folder itself holds one thing. A Mac also knows older layouts, which nobody makes now.
    (await v.at(a.id)).forEach(function (e){ odd(e.name === "Contents" || /^(\.DS_Store|\.LSOverride|Icon\r|\.SoftwareDepot\.tracking)$/.test(e.name)); });
    var inside = await folder(a.id, "Contents"), all = await v.at(inside.id);
    // A Mac prefers "Info-macos.plist" when there is one, and codesign seals only the other.
    all.forEach(function (e){ odd(!/^info[-~].*\.plist$/i.test(D.fold(e.name))); });
    var settings = await file(inside.id, "Info.plist"), signs = await v.child(inside.id, "_CodeSignature");
    odd(settings && settings.size <= CAP.plist);
    out.plist = await settings.read(0, settings.size);
    var info;
    try { info = P.parse(out.plist, true); } catch (e){ odd(false); }
    odd(info instanceof Map);
    // "CFBundleExecutable-macos" is what a Mac goes by, and it says so in place of the plain name.
    info.forEach(function (x, key){ odd(!/[-~]mac/i.test(key)); });
    out.info = about(info);
    // With no name for the main program, a Mac takes the name of the app.
    odd(!info.has("NSExecutable") && !info.twice.has("CFBundleExecutable"));
    var name = info.has("CFBundleExecutable") ? info.get("CFBundleExecutable") : "";
    if (name === "") name = a.name.replace(/\.app$/i, "");
    odd(typeof name === "string" && !/[/:\0]/.test(name) && name !== "." && name !== "..");
    var main = await file((await folder(inside.id, "MacOS")).id, name);
    odd(main && main.size);
    out.main = main;
    if (signs){ odd(signs.kind === "folder"); out.list = await file(signs.id, "CodeResources"); odd(!out.list || out.list.size <= CAP.list); }
    // Old apps have a link here, to the list of files.
    var ticket = await v.child(inside.id, "CodeResources");
    if (ticket && ticket.kind !== "link"){
      odd(ticket.kind === "file");
      var t = await v.file(ticket);
      out.ticket = t.size <= CAP.ticket ? await t.read(0, t.size) : new Uint8Array(0);
    }
    var first = await main.read(0, Math.min(2, main.size));
    if (first[0] === 0x23 && first[1] === 0x21) out.script = true;
    else {
      out.program = await program(main);
      out.program.forEach(function (s){ if (s.seal) s.seal = superblob(s.bytes); });
      var owns = out.program.map(function (s){ return s.seal ? JSON.stringify(s.seal.entitlements) : ""; });
      out.entitlements = owns.every(function (x){ return x === owns[0]; }) && out.program[0].seal ? out.program[0].seal.entitlements : owns[0] || owns.some(Boolean) ? undefined : null;
    }
    out.needs = needs(info, out.program || []);
    out.asks = asks(info, out.entitlements);
    try { out.icon = await icon(info, inside.id); } catch (e){ if (e.name === "NotReadableError") throw e; }   // only a picture
    return out;

    async function folder(id, name){ var e = await v.child(id, name); odd(e && e.kind === "folder"); return e; }
    async function file(id, name){ var e = await v.child(id, name); if (!e) return null; odd(e.kind === "file"); return v.file(e); }
    async function icon(info, id){
      var name = info.get("CFBundleIconFile"), res = await v.child(id, "Resources"), f, list, p, best = null;
      if (typeof name !== "string" || !name || !res || res.kind !== "folder") return "";
      f = await file(res.id, /\.icns$/i.test(name) ? name : name + ".icns");
      if (!f || f.size > CAP.icon) return "";
      list = await f.read(0, f.size);
      for (p = 8; p + 8 < list.length;){
        var n = view(list).getUint32(p + 4), u = list.subarray(p + 8, p + n), pic = C.picture(u);
        if (n < 8 || p + n > list.length) break;
        if (pic && pic.type === "image/png" && pic.w === pic.h && pic.w >= 64 && pic.w <= 512 && (!best || pic.w === 128 || best.w !== 128 && pic.w < best.w)) best = { w: pic.w, u: u };
        p += n;
      }
      return best ? "data:image/png;base64," + C.base64(best.u) : "";
    }
  }
  // A setting that is text. undefined if the app gives two different answers.
  function text(info, key){
    var x = info.get(key);
    // A Mac takes the answer for its own kind of computer, if there is one.
    for (var k of info.keys()) if (k.indexOf(key) === 0 && /^[-~]/.test(k.slice(key.length))) return undefined;
    return info.twice.has(key) ? undefined : typeof x === "string" ? x : x == null ? "" : undefined;
  }
  function about(info){
    return { name: text(info, "CFBundleDisplayName") || text(info, "CFBundleName"), id: text(info, "CFBundleIdentifier"), version: text(info, "CFBundleShortVersionString") || text(info, "CFBundleVersion") };
  }

  // ---------- The main program ----------
  var CPU = new Map([[0x01000007, "Intel"], [0x0100000c, "Apple silicon"], [7, "32-bit Intel"], [18, "PowerPC"], [0x01000012, "PowerPC"]]);
  // One program for each kind of Mac, in one file, or a single one.
  async function program(f){
    var head = await f.read(0, Math.min(4096, f.size)), d, out = [], end, i;
    odd(head.length >= 32);
    d = view(head);
    if (d.getUint32(0) !== 0xcafebabe) return [await slice(f, 0, f.size, null)];
    var many = d.getUint32(4);
    odd(many >= 1 && many <= CAP.slices);
    end = 8 + many * 20;
    for (i = 0; i < many; i++){
      var p = 8 + i * 20, at = d.getUint32(p + 8), size = d.getUint32(p + 12), align = d.getUint32(p + 16);
      odd(align <= 15 && !(at % (1 << align)) && at >= end && at - end < 1 << align && size >= 32 && at + size <= f.size);
      odd(!(await f.read(end, at - end)).some(Boolean));
      var one = await slice(f, at, size, [d.getUint32(p), d.getUint32(p + 4)]);
      odd(!out.some(function (x){ return x.cpu === one.cpu && x.sub === one.sub; }));
      out.push(one); end = at + size;
    }
    odd(end === f.size && out.reduce(function (n, s){ return n + (s.bytes ? s.bytes.length : 0); }, 0) <= CAP.signature);
    return out;
  }
  async function slice(f, at, size, want){
    var h = view(await f.read(at, 32)), magic = h.getUint32(0), little = magic === 0xcffaedfe || magic === 0xcefaedfe, wide = magic === 0xcffaedfe || magic === 0xfeedfacf;
    odd(little || wide || magic === 0xfeedface);
    var cpu = h.getUint32(4, little), sub = h.getUint32(8, little), many = h.getUint32(16, little), bytes = h.getUint32(20, little), from = wide ? 32 : 28;
    odd(h.getUint32(12, little) === 2 && many >= 1 && many <= CAP.commands && bytes <= CAP.commandBytes && from + bytes <= size && CPU.has(cpu));
    odd(!want || want[0] === cpu && want[1] === sub);
    var u = await f.read(at + from, bytes), v = view(u), p = 0, min = null, seal = null, last = null;
    for (var i = 0; i < many; i++){
      odd(p + 8 <= bytes);
      var type = v.getUint32(p, little), n = v.getUint32(p + 4, little);
      odd(n >= 8 && !(n % 4) && p + n <= bytes);
      if (type === 0x24 || type === 0x32){                          // the oldest macOS it was built for
        odd(!min && n >= 16);
        var mac = type === 0x24 || v.getUint32(p + 8, little) === 1;
        min = { mac: mac, version: dotted(v.getUint32(p + (type === 0x24 ? 8 : 12), little)) };
      }
      if (type === 0x1d){ odd(!seal && n === 16); seal = [v.getUint32(p + 8, little), v.getUint32(p + 12, little)]; }
      if (type === 0x19){ odd(n >= 72); last = [big(v, p + 40, little), big(v, p + 48, little)]; }
      if (type === 1){ odd(n >= 56); last = [v.getUint32(p + 32, little), v.getUint32(p + 36, little)]; }
      p += n;
    }
    odd(p === bytes);
    var out = { cpu: cpu, sub: sub & 0xffffff, name: CPU.get(cpu), at: at, size: size, min: min, seal: null, bytes: null, code: size };
    if (seal){                                                      // it is the last thing in the program
      odd(seal[0] >= from + bytes && seal[1] >= 12 && seal[0] + seal[1] === size && last && last[0] + last[1] === size && seal[1] <= CAP.signature);
      out.bytes = await f.read(at + seal[0], seal[1]); out.seal = true; out.code = seal[0];
    }
    return out;
  }
  function big(d, p, little){
    var hi = d.getUint32(p + (little ? 4 : 0), little), lo = d.getUint32(p + (little ? 0 : 4), little);
    odd(hi < 0x200000);
    return hi * 4294967296 + lo;
  }
  function dotted(x){ return (x >>> 16) + "." + (x >>> 8 & 255) + (x & 255 ? "." + (x & 255) : ""); }

  // ---------- The oldest macOS ----------
  function plain(s){ return /^\d{1,3}(\.\d{1,3}){0,2}$/.test(s) ? s.split(".").map(Number).join(".").replace(/(\.0)+$/, "") : null; }
  function older(a, b){
    a = a.split("."); b = b.split(".");
    for (var i = 0; i < 3; i++) if ((a[i] || 0) - (b[i] || 0)) return (a[i] || 0) - (b[i] || 0) < 0;
    return false;
  }
  // For each kind of Mac: `says` is from the settings, and `built` from the program. null: not there.
  // undefined: this page couldn't tell.
  function needs(info, slices){
    var says = text(info, "LSMinimumSystemVersion"), by = info.get("LSMinimumSystemVersionByArchitecture");
    if (says) says = plain(says) || undefined; else if (says === "") says = null;
    if (info.twice.has("LSMinimumSystemVersionByArchitecture") || by && !(by instanceof Map)) says = by = undefined;
    return slices.map(function (s){
      var arch = s.cpu === 0x01000007 ? "x86_64" : s.cpu === 0x0100000c ? "arm64" : s.cpu === 7 ? "i386" : "ppc", x = says;
      if (by && by.has(arch)) x = plain(String(by.get(arch))) || undefined;
      if (x && arch === "arm64" && older(x, "11")) x = "11";        // the first macOS for these Macs
      return { name: s.name, says: x, built: !s.min ? null : s.min.mac ? plain(s.min.version) : undefined };
    });
  }

  // ---------- What it asks for ----------
  // [title, meaning, settings that give the reason (NS…UsageDescription), entitlements]
  // `*` at the end of an entitlement stands for any name that starts so.
  var S = "com.apple.security.", V = "com.apple.developer.", T = S + "temporary-exception.";
  var ASKS = [
    ["Camera", "Take pictures and video", ["Camera"], [S + "device.camera"]],
    ["Microphone", "Record sound", ["Microphone"], [S + "device.audio-input", S + "device.microphone"]],
    ["Sound from other apps", "Record what your Mac plays", ["AudioCapture"], []],
    ["Screen", "Record your screen", ["ScreenCapture"], [V + "persistent-content-capture"]],
    ["Speech", "Send what you say to Apple to turn it into text", ["SpeechRecognition"], []],
    ["Contacts", "Read or change your contacts", ["Contacts"], [S + "personal-information.addressbook"]],
    ["Calendar", "Read or change your calendar", ["Calendars", "CalendarsFullAccess", "CalendarsWriteOnlyAccess"], [S + "personal-information.calendars"]],
    ["Reminders", "Read or change your reminders", ["Reminders", "RemindersFullAccess"], []],
    ["Photos", "See or add to your photos", ["PhotoLibrary", "PhotoLibraryAdd"], [S + "personal-information.photos-library"]],
    ["Location", "Know where you are", ["Location", "LocationAlways", "LocationWhenInUse", "LocationAlwaysAndWhenInUse"], [S + "personal-information.location"]],
    ["Control other apps", "Work other apps for you, and read what they show", ["AppleEvents"], [S + "automation.apple-events", T + "apple-events*", S + "scripting-targets"]],
    ["Administrator", "Change system settings with your password", ["SystemAdministration"], []],
    ["Data of other apps", "Read files that other apps keep", ["AppData"], []],
    ["Desktop", "Read files on your desktop", ["DesktopFolder"], []],
    ["Documents", "Read files in your Documents folder", ["DocumentsFolder"], []],
    ["Downloads", "Read files in your Downloads folder", ["DownloadsFolder"], [S + "files.downloads.*"]],
    ["Drives", "Read files on USB and other drives", ["RemovableVolumes"], []],
    ["Shared drives", "Read files on network drives", ["NetworkVolumes"], []],
    ["More files", "Read or change files outside its own, without asking", [], [T + "files.*", S + "files.all"]],
    ["Cloud files", "Read files kept by cloud storage apps", ["FileProviderDomain", "FileProviderPresence"], []],
    ["Bluetooth", "Find and connect to Bluetooth devices", ["BluetoothAlways", "BluetoothPeripheral"], [S + "device.bluetooth"]],
    ["USB devices", "Talk to devices plugged into your Mac", [], [S + "device.usb", V + "accessory-access.usb"]],
    ["Local network", "Find and connect to devices on your network", ["LocalNetwork"], []],
    ["Music", "See your music and what you play", ["AppleMusic"], [S + "assets.music.*"]],
    ["Home", "Work the lights, locks, and other things in your home", ["HomeKit"], [V + "homekit"]],
    ["Health data", "Read or change your health data", ["HealthShare", "HealthUpdate", "HealthClinicalHealthRecordsShare"], [V + "healthkit"]],
    ["Movement", "Know when you move", ["Motion"], []],
    ["Siri", "Let Siri use it", ["Siri"], [V + "siri"]],
    ["Focus", "See whether you turned on Focus", ["FocusStatus"], []],
    ["Follow you", "Follow what you do in other apps and websites", ["UserTracking"], []],
    ["Watch programs", "See every program that starts and every file it opens", [], [V + "endpoint-security.client"]],
    ["Internet traffic", "Read, change, or block your internet traffic, or run a VPN", [], [V + "networking.networkextension", V + "networking.vpn.api"]],
    ["System extension", "Add a part to macOS itself, if you allow it", ["SystemExtension"], [V + "system-extension.install", V + "system-extension.redistributable"]],
    ["Drivers", "Talk to hardware through a driver of its own", [], [V + "driverkit*"]],
    ["Saved passwords", "Fill in passwords, or keep them for you", [], [V + "authentication-services.autofill-credential-provider"]],
    ["Unchecked parts", "Load parts that its maker didn’t sign", [], [S + "cs.disable-library-validation"]],
    ["Unchecked code", "Make and run new code while it’s open. Browsers and games often do.", [], [S + "cs.allow-unsigned-executable-memory", S + "cs.disable-executable-page-protection", S + "cs.allow-jit"]],
    ["Debugging", "Let other programs read and change it as it runs. Test versions do this.", [], [S + "get-task-allow"]],
    ["Other programs", "Read and change other programs as they run", [], [S + "cs.debugger"]]
  ];
  function hit(list, name){ return list.some(function (x){ return x === name || /\*$/.test(x) && name.indexOf(x.slice(0, -1)) === 0; }); }
  // { box, items, rest, partial }: box true if macOS limits the app to its own files, false if
  // not, and undefined if this page couldn't tell. rest: names this page has no words for.
  function asks(info, own){
    var on = [], reasons = new Map(), out = { box: own === undefined ? undefined : false, partial: own === undefined, items: [], rest: [] };
    info.forEach(function (x, key){
      var m = /^NS(.+)UsageDescription$/.exec(key);
      if (m) reasons.set(m[1], info.twice.has(key) || typeof x !== "string" ? "" : x);
      else if (/UsageDescription/.test(key)) out.rest.push(key);
    });
    if (own) Object.keys(own).forEach(function (k){ if (own[k] !== false && !(Array.isArray(own[k]) && !own[k].length)) on.push(k); });
    if (on.indexOf(S + "app-sandbox") >= 0) out.box = own[S + "app-sandbox"] === true ? true : undefined;
    var left = new Set(on.filter(function (k){ return k !== S + "app-sandbox"; })), said = new Set(reasons.keys());
    ASKS.forEach(function (a){
      var why = a[2].filter(function (k){ return reasons.has(k); }), mine = on.filter(function (k){ return hit(a[3], k); });
      if (!why.length && !mine.length) return;
      out.items.push({ title: a[0], text: a[1], reasons: Array.from(new Set(why.map(function (k){ return reasons.get(k); }).filter(Boolean))) });
      mine.forEach(function (k){ left.delete(k); }); why.forEach(function (k){ said.delete(k); });
    });
    said.forEach(function (k){ out.rest.push("NS" + k + "UsageDescription"); });
    left.forEach(function (k){ out.rest.push(k); });
    return out;
  }

  // ---------- The code signature ----------
  // A box of parts, one after another. Each part has a number: what it is.
  function superblob(u){
    var d = view(u), out = { books: [], parts: new Map(), entitlements: null };
    try {
      need(u.length >= 12 && d.getUint32(0) === 0xfade0cc0, "not a code signature");
      var size = d.getUint32(4), many = d.getUint32(8), at = 12 + many * 8, before = -1, i;
      need(many >= 1 && many <= CAP.blobs && size <= u.length && at <= size, "too many parts");
      for (i = 0; i < many; i++){
        var slot = d.getUint32(12 + i * 8), from = d.getUint32(16 + i * 8), n;
        need(slot > before && from === at && at + 8 <= size, "a part out of place");
        n = d.getUint32(at + 4);
        need(n >= 8 && at + n <= size, "a part is too long");
        out.parts.set(slot, u.subarray(at, at + n));
        before = slot; at += n;
      }
      need(at === size, "something after the last part");
      out.parts.forEach(function (b, slot){
        var magic = view(b).getUint32(0), right = slot === 0 || slot >= 0x1000 && slot < 0x1005 ? 0xfade0c02 : slot === 2 ? 0xfade0c01 : slot === 5 ? 0xfade7171 : slot === 7 ? 0xfade7172 : slot === 0x10000 || slot === 0x10002 ? 0xfade0b01 : 0;
        need(right && magic === right, "a part of an unknown kind");
        if (right === 0xfade0c02) out.books.push(book(b));
      });
      var one = out.books[0];
      out.books.forEach(function (x){ need(x.id === one.id && x.team === one.team && x.flags === one.flags && x.limit === one.limit && x.page === one.page, "two parts that don't agree"); });
      need(new Set(out.books.map(function (x){ return x.hash; })).size === out.books.length, "a part is there twice");
      var xml = out.parts.get(5), der = out.parts.get(7), a, b;
      if (xml){ a = P.parse(xml.subarray(8)); need(a instanceof Map, "not a list"); a = own(a); }
      if (der) b = owned(C.der(der.subarray(8)));
      need(!xml || !der || JSON.stringify(a) === JSON.stringify(b), "two lists that don't agree");
      if (xml || der) out.entitlements = a || b;
      out.ok = true;
    } catch (e){ return { ok: false, books: [], parts: new Map(), entitlements: undefined }; }
    return out;
  }
  // The code directory: the hashes of the program, piece by piece, and of the parts beside it.
  function book(u){
    var d = view(u), v = d.getUint32(8), at = d.getUint32(16), id = d.getUint32(20), special = d.getUint32(24), many = d.getUint32(28), size = u[36], kind = u[37], head = v >= 0x20600 ? 108 : v >= 0x20500 ? 96 : v >= 0x20400 ? 88 : v >= 0x20300 ? 64 : v >= 0x20200 ? 52 : v >= 0x20100 ? 48 : 44;
    var hash = new Map([[1, ["SHA-1", 20, 20]], [2, ["SHA-256", 32, 32]], [3, ["SHA-256", 20, 32]], [4, ["SHA-384", 48, 48]]]).get(kind);
    need(u.length >= head && v >= 0x20001 && v <= 0x20600 && hash && hash[1] === size && special <= CAP.special, "of an unknown kind");
    need(v < 0x20100 || !d.getUint32(44), "in pieces");
    need(v < 0x20300 || !d.getUint32(56) && !d.getUint32(60), "too big");
    need(at - special * size >= head && at + many * size <= u.length, "a list outside the part");
    var out = { raw: u, flags: d.getUint32(12), limit: d.getUint32(32), page: u[39], hash: hash[0], size: size, special: special, many: many, id: word(id), team: "" };
    if (v >= 0x20200 && d.getUint32(48)) out.team = word(d.getUint32(48));
    need(!u[38], "a part of macOS");
    need(out.page === 0 ? many === 1 : (out.page === 12 || out.page === 14) && many === Math.ceil(out.limit / (1 << out.page)), "the wrong number of pieces");
    out.piece = function (i){ return u.subarray(at + i * size, at + i * size + size); };
    return out;
    function word(p){
      var end = u.indexOf(0, p);
      need(p >= head && end > p && end - p < 1024, "a bad name");
      return new TextDecoder("utf-8", { fatal: true }).decode(u.subarray(p, end));
    }
  }
  // Entitlements in the form of plain values, sorted, so that two copies can be compared.
  function own(x){
    if (x instanceof Map){ var out = {}; Array.from(x.keys()).sort().forEach(function (k){ set(out, k, own(x.get(k))); }); return out; }
    if (Array.isArray(x)) return x.map(own);
    need(typeof x === "string" || typeof x === "number" || typeof x === "boolean", "an unknown value");
    return x;
  }
  function set(o, k, x){ need(k !== "__proto__" && !Object.hasOwn(o, k), "a name used twice"); o[k] = x; }
  function owned(node){
    var top = C.kids(node);
    need(node.tag === 0x70 && node.end === node.b.length && top.length === 2 && top[0].tag === 2 && hex(C.body(top[0])) === "01", "an unknown form");
    return value(top[1], 0);
    function value(n, deep){
      var b = C.body(n), out;
      need(deep < CAP.nest, "too deep");
      if (n.tag === 1){ need(b.length === 1, "a bad value"); return b[0] !== 0; }
      if (n.tag === 2){ need(b.length >= 1 && b.length <= 6 && b[0] < 128, "a bad value"); return b.reduce(function (s, y){ return s * 256 + y; }, 0); }
      if (n.tag === 12) return new TextDecoder("utf-8", { fatal: true }).decode(b);
      if (n.tag === 0x30) return C.kids(n).map(function (k){ return value(k, deep + 1); });
      need(n.tag === 0xb0, "an unknown value");
      out = {};
      C.kids(n).map(function (k){ var pair = C.kids(k); need(k.tag === 0x30 && pair.length === 2 && pair[0].tag === 12, "a bad value"); return [value(pair[0], deep), value(pair[1], deep + 1)]; })
        .sort(function (x, y){ return x[0] < y[0] ? -1 : 1; }).forEach(function (p){ set(out, p[0], p[1]); });
      return out;
    }
  }

  // ---------- Who signed it ----------
  // Apple's tool writes parts of this without their length, and ends them with two zeros.
  // Here every length is filled in, and no other byte changes.
  function definite(u){
    function one(p, deep){
      need(p + 2 <= u.length && deep < CAP.nest, "the signature is cut short");
      if (u[p + 1] !== 0x80){ var n = C.tlv(u, p, u.length); return { bytes: u.subarray(p, n.end), end: n.end }; }
      need(u[p] & 0x20, "the signature has a bad length");
      var parts = [], size = 0, q = p + 2;
      while (u[q] || u[q + 1]){ var k = one(q, deep + 1); parts.push(k.bytes); size += k.bytes.length; q = k.end; need(parts.length < 2000, "too many parts"); }
      need(q + 2 <= u.length, "the signature is cut short");
      var out = new Uint8Array(6 + size), at = 6;
      out[0] = u[p]; out[1] = 0x84; view(out).setUint32(2, size);
      parts.forEach(function (x){ out.set(x, at); at += x.length; });
      return { bytes: out, end: q + 2 };
    }
    var all = one(0, 0);
    need(all.end === u.length, "something after the signature");
    return all.bytes;
  }
  var ISSUED = new Map([["1.2.840.113549.1.1.5", "SHA-1"], ["1.2.840.113549.1.1.11", "SHA-256"], ["1.2.840.113549.1.1.12", "SHA-384"], ["1.2.840.10045.4.3.2", "SHA-256"], ["1.2.840.10045.4.3.3", "SHA-384"]]);
  function madeBy(cert, key){ return C.verify(key, ISSUED.get(C.oid(C.kids(cert.kind)[0])), C.body(cert.signature).subarray(1), cert.signed); }
  // The parts of a certificate that say what it may do.
  function extra(cert){
    var out = new Map(), box = cert.more.find(function (n){ return n.tag === 0xa3; });
    if (box) C.kids(C.kids(box)[0]).forEach(function (n){ var k = C.kids(n), id = C.oid(k[0]); need(!out.has(id), "a part is there twice"); out.set(id, C.body(k[k.length - 1])); });
    return out;
  }
  function maker(cert){
    var c = extra(cert).get("2.5.29.19"), k = c && C.kids(C.der(c));
    return !!k && k.length > 0 && k[0].tag === 1 && C.body(k[0])[0] === 255;
  }
  // The certificate that made this one, if it is Apple's: made by Apple's own key, and allowed
  // to make others. null if there is none.
  async function apple(cert, raws, rootKey){
    var key = Uint8Array.from(atob(rootKey), function (c){ return c.charCodeAt(0); });
    for (var raw of raws){
      var up; try { up = await C.certificate(raw); } catch (e){ continue; }
      if (!same(up.subjectRaw, cert.issuerRaw) || !maker(up)) continue;
      if (await madeBy(cert, up.key) && await madeBy(up, key)) return up;
    }
    return null;
  }
  // Apple gives out certificates for many uses, such as payments. A Mac takes only one for code.
  function signsCode(cert){
    var use = extra(cert).get("2.5.29.37");
    return !!use && C.kids(C.der(use)).some(function (n){ return C.oid(n) === "1.3.6.1.5.5.7.3.3"; });
  }
  function field(cert, id){
    var found = [];
    C.kids(C.der(cert.subjectRaw)).forEach(function (set){ C.kids(set).forEach(function (pair){ var k = C.kids(pair); if (C.oid(k[0]) === id) found.push(new TextDecoder().decode(C.body(k[1]))); }); });
    return found.length === 1 ? found[0] : "";
  }
  var DEVELOPER = "1.2.840.113635.100.6.1.13", DEVELOPERS = "1.2.840.113635.100.6.2.6", TICKETS = "1.2.840.113635.100.6.1.30";
  // { state, trust, name, team }. trust: "developer" (Apple gave this certificate for sharing
  // apps), "apple" (Apple gave it for something else), or "none" (anyone could have made it).
  async function signer(seal){
    var first = seal.books[0], cms = seal.parts.get(0x10000), none = { state: "unchecked", trust: "none", name: "", team: "" };
    if (!seal.ok || !first) return none;
    if (first.flags & 2) return cms && cms.length > 8 || first.team ? none : { state: "adhoc", trust: "none", name: "", team: "" };
    if (!cms || cms.length <= 8) return none;
    var whole = definite(cms.subarray(8)), p7 = C.pkcs7(whole);
    if (!shape(whole)) return none;
    var who = await C.signer(p7, p7.signers[0], first.raw);
    if (who.ok === false) return { state: "changed", trust: "none", name: "", team: "" };
    if (!who.ok || !await listed(C.kids(p7.signers[0]).find(function (n){ return n.tag === 0xa0; }), seal.books)) return none;
    var up = await apple(who.cert, p7.certs, ROOTS.signing), out = { state: "unchanged", trust: "none", name: who.cert.name, team: "", print: who.cert.fingerprint };
    if (!up) return out;
    out.trust = "apple"; out.name = field(who.cert, "2.5.4.3"); out.team = field(who.cert, "2.5.4.11");
    if (!/^[A-Z0-9]{10}$/.test(out.team) || first.team && first.team !== out.team) return none;
    if (!signsCode(who.cert)) return none;
    if (extra(who.cert).has(DEVELOPER) && extra(up).has(DEVELOPERS)){
      out.trust = "developer";
      out.name = out.name.replace(/^Developer ID Application: /, "").replace(" (" + out.team + ")", "");
    }
    return out;
  }
  // The parts of the envelope that the signature itself doesn't cover, in the one form that
  // Apple's tool writes.
  function shape(u){
    function tags(list){ return list.map(function (n){ return n.tag.toString(16); }).join(" "); }
    var top = C.der(u), a = C.kids(top), b = C.kids(a[1]), s = C.kids(b[0]), signers = C.kids(s[s.length - 1]), one = C.kids(signers[0]), kinds = C.kids(s[1]);
    var certs = s[3] && s[3].tag === 0xa0 ? C.kids(s[3]) : [], hash = hex(C.whole(one[2])), keys = ["1.2.840.113549.1.1.1", "1.2.840.113549.1.1.11", "1.2.840.10045.2.1"];
    return top.tag === 0x30 && tags(a) === "6 a0" && tags(b) === "30" && tags(s) === "2 31 30 a0 31" && hex(C.body(s[0])) === "01" && kinds.length === 1 && hex(C.whole(kinds[0])) === hash &&
      tags(C.kids(s[2])) === "6" && C.oid(C.kids(s[2])[0]) === "1.2.840.113549.1.7.1" && certs.length > 0 && certs.every(function (c){ return c.tag === 0x30; }) && signers.length === 1 &&
      /^2 30 30 a0 30 4( a1)?$/.test(tags(one)) && hex(C.body(one[0])) === "01" && tags(C.kids(one[1])) === "30 2" && /^6( 5)?$/.test(tags(C.kids(one[4]))) && keys.indexOf(C.oid(C.kids(one[4])[0])) >= 0;
  }
  // The signature covers the first code directory, and lists the hashes of all of them.
  async function listed(attrs, books){
    if (!attrs) return false;
    var found = C.kids(attrs).map(C.kids).filter(function (a){ return C.oid(a[0]) === "1.2.840.113635.100.9.1"; });
    if (!found.length) return books.length === 1;
    var list = found.length === 1 && P.parse(C.body(C.kids(found[0][1])[0])).get("cdhashes");
    if (!Array.isArray(list) || list.length !== books.length) return false;
    for (var i = 0; i < books.length; i++) if (!same(P.bytes(list[i]), await cut(books[i]))) return false;
    return true;
  }
  async function cut(b){ return (await C.digest(b.hash, b.raw)).subarray(0, 20); }

  // ---------- Was it changed? ----------
  // `beside` gives the bytes that a special slot covers, or null for one this page can't check.
  // true, false, or null (couldn't check).
  async function sealed(seal, beside){
    for (var b of seal.books){
      for (var i = 1; i <= b.special; i++){
        var want = b.piece(-i), empty = !want.some(Boolean), u = i === 2 || i === 5 || i === 7 ? seal.parts.get(i) || null : beside.has(i) ? await beside.get(i)() : null;
        if (empty){ if (u) return null; continue; }                  // a part that nobody sealed
        if (!u) return null;
        if (!same((await C.digest(b.hash, u)).subarray(0, b.size), want)) return false;
      }
      for (var slot of seal.parts.keys()) if (slot > b.special && slot < 0x1000) return null;
      for (slot of beside.keys()) if (slot > b.special && await beside.get(slot)()) return null;
    }
    return true;
  }
  // The pieces of one program.
  async function pieces(f, s, tick){
    for (var b of s.seal.books){
      if (b.limit !== s.code || !b.page) return null;
      var unit = 1 << b.page, step = MB / unit;
      for (var i = 0; i < b.many; i += step){
        var u = await f.read(s.at + i * unit, Math.min(MB, b.limit - i * unit)), jobs = [];
        for (var k = 0; k * unit < u.length; k++) jobs.push(C.digest(b.hash, u.subarray(k * unit, (k + 1) * unit)));
        var got = await Promise.all(jobs);
        for (k = 0; k < got.length; k++) if (!same(got[k].subarray(0, b.size), b.piece(i + k))) return false;
        tick(u.length / s.seal.books.length);
      }
    }
    return true;
  }
  var ORDER = ["changed", "unchecked"];
  function worst(states){ return ORDER.find(function (x){ return states.indexOf(x) >= 0; }) || (states.every(function (x){ return x === states[0]; }) ? states[0] : "unchecked"); }

  // A ticket or a list of what the app can ask for counts only if the signature holds. If not, the
  // ticket may be for another program, and nobody knows what the list is worth.
  async function sign(facts, app, progress){
    var out = await verdict(facts, app, progress), holds = /^(unchanged|adhoc|unsigned)$/.test(out.state);
    out.asks = holds || app.bad ? app.asks : Object.assign({}, app.asks, { box: undefined, partial: true });
    if (out.state === "unchecked" && (out.ticket !== "none" || app.ticket)) out.ticket = "unread";
    if (out.state === "unsigned" && app.ticket) out.ticket = "other";
    return out;
  }
  async function verdict(facts, app, progress){
    var out = { state: "unchecked", trust: "none", name: "", team: "", ticket: "none" }, list = app.program;
    if (app.bad || !list) return out;
    if (list.every(function (s){ return !s.seal; })){ out.state = "unsigned"; return out; }
    if (!list.every(function (s){ return s.seal && s.seal.ok; })) return out;
    var total = 0, done = 0, whos = [], states = [];
    list.forEach(function (s){ total += s.code; });
    var beside = new Map([[1, async function (){ return app.plist; }], [3, async function (){ return app.list ? app.list.read(0, app.list.size) : null; }]]);
    for (var s of list){
      var who;
      try { who = await signer(s.seal); } catch (e){ who = { state: "unchecked", trust: "none" }; }
      whos.push(who); states.push(who.state);
      var a = await sealed(s.seal, beside), b = await pieces(app.main, s, function (n){ done += n; if (progress) progress(done / total); });
      if (a === false || b === false) states.push("changed");
      else if (!a || !b || !s.seal.books[0].special || !s.seal.books[0].piece(-1).some(Boolean)) states.push("unchecked");
    }
    var one = whos[0];
    out.state = worst(states.filter(function (x){ return x !== "unchanged" && x !== "adhoc"; }).concat(whos.map(function (w){ return w.state; })));
    if (!whos.every(function (w){ return w.print === one.print && w.trust === one.trust && w.name === one.name && w.team === one.team; })) out.state = out.state === "changed" ? "changed" : "unchecked";
    if (out.state === "unchanged"){ out.trust = one.trust; out.name = one.name; out.team = one.team; }
    out.ticket = await covers(app.ticket, list);
    if (out.ticket !== "match" && facts.ticket === undefined) facts.ticket = await imageTicket(facts);
    if (out.ticket !== "match"){
      var also = await covers(facts.ticket, list);
      if (also === "match") out.ticket = "image"; else if (out.ticket === "none") out.ticket = also;
    }
    return out;
  }

  // ---------- Apple's notarization ticket ----------
  // "s8ch", then two certificates, a list of what Apple looked at, and Apple's signature over
  // all of it. The list holds the first 20 bytes of the hash of each code directory.
  async function ticket(u){
    var d = view(u), names = new Map([[1, "SHA-1"], [2, "SHA-256"]]);
    need(u.length > 40 && hex(u.subarray(0, 4)) === "73386368" && d.getUint32(4, true) === 1, "not a ticket");
    var c = d.getUint32(8, true), n = d.getUint32(12, true), at = 16 + c, end = at + n;
    need(end < u.length && n >= 24, "the ticket is cut short");
    var top = C.der(u.subarray(16, at)), raws = C.kids(top).map(C.whole);
    need(top.end === c && raws.length === 2, "a ticket of an unknown kind");
    var leaf = await C.certificate(raws[0]);
    need(await apple(leaf, raws.slice(1), ROOTS.ticket) && extra(leaf).has(TICKETS), "a ticket that isn't Apple's");
    need(await C.verify(leaf.key, "SHA-256", u.subarray(end), u.subarray(0, end)), "a ticket that was changed");
    var many = d.getUint32(at + 8, true), out = new Set();
    need(hex(u.subarray(at, at + 8)) === "6738746b02001400" && !d.getUint32(at + 12, true) && n === 24 + many * 21, "a ticket of an unknown kind");
    for (var p = at + 24; p < end; p += 21) out.add(names.get(u[p]) + hex(u.subarray(p + 1, p + 21)));
    return out;
  }
  var STRONG = ["SHA-384", "SHA-256", "SHA-1"];
  // "none", "match" (it names each of these), "other" (it doesn't), or "unread".
  async function covers(u, list){
    if (!u) return "none";
    var on;
    try { on = await ticket(u); } catch (e){ return "unread"; }
    for (var s of list){
      var b = STRONG.map(function (h){ return s.seal.books.find(function (x){ return x.hash === h; }); }).find(Boolean);   // a Mac goes by this one
      if (!on.has(b.hash + hex(await cut(b)))) return "other";
    }
    return "match";
  }

  // ---------- The disk image's own signature ----------
  async function imageSeal(facts){
    if (!facts.signed) return null;
    if (facts.seal === undefined) facts.seal = facts.signed.size <= CAP.signature ? superblob(await C.read(facts.blob, facts.signed.at, facts.signed.size)) : { ok: false, books: [], parts: new Map() };
    return facts.seal;
  }
  async function imageTicket(facts){
    var seal = await imageSeal(facts), t = seal && seal.parts.get(0x10002);
    return t ? t.subarray(8) : null;
  }
  async function image(facts, progress){
    var out = { state: "unsigned", trust: "none", name: "", team: "", ticket: "none" }, seal = await imageSeal(facts), t = await imageTicket(facts);
    if (!seal || seal.ok && !seal.books.length){ if (t) out.ticket = "other"; return out; }
    out.state = "unchecked";
    if (!seal.ok) return out;
    var who, b = seal.books[0], koly = facts.koly.slice();
    koly.fill(0, 304, 312);                                          // written after it was signed
    try { who = await signer(seal); } catch (e){ return out; }
    out.ticket = await covers(t, [{ seal: seal }]);
    out.state = who.state;
    if (who.state === "changed" || who.state === "unchecked") return out;
    if (seal.books.length !== 1 || b.page || b.limit !== facts.signed.at){ out.state = "unchecked"; return out; }
    var beside = await sealed(seal, new Map([[6, async function (){ return koly; }]]));
    if (beside === false) out.state = "changed";
    else if (!beside || b.special < 6 || !b.piece(-6).some(Boolean)) out.state = "unchecked";
    else {
      var got = (await C.hashRanges(facts.blob, [[0, b.limit]], [b.hash], progress))[b.hash];
      if (!got) out.state = "unchecked";
      else if (!same(got.subarray(0, b.size), b.piece(0))) out.state = "changed";
    }
    if (out.state === "unchanged"){ out.trust = who.trust; out.name = who.name; out.team = who.team; }
    return out;
  }

  root.DMGCORE = { open: open, sign: sign, image: image, older: older, ROOTS: ROOTS, CAP: CAP };
})(typeof window !== "undefined" ? window : globalThis);
