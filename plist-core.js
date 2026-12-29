/* plist-core: reads a property list, the settings format of the Mac, in its text form and in
   its binary form. No DOM, no libraries, no network. sign-core.js must load first.

   A list can be written so that macOS and this page read it differently, to hide something. So
   only the one form that Apple's tools write is accepted. Anything else throws: a setting
   named twice, a sign that isn't defined, text in an odd place, or an old kind of list. A space
   is one of four signs: a Mac takes no other between the parts.

   PLIST.parse(bytes) -> a Map, an array, a string, a number, true, false, { date } or { data }
   PLIST.parse(bytes, true) allows a name twice in the text form, because real apps have some.
   A Mac takes the last one. Names with two different answers are in the Map's `twice`. */
(function (root) {
  "use strict";
  var C = root.SIGNCORE, need = C.need, view = C.view;
  var CAP = { depth: 64, items: 200000 };

  function parse(u, loose){ return C.hex(u.subarray(0, 8)) === "62706c6973743030" ? binary(u) : text(u, loose); }

  // ---------- Text ----------
  var HEAD = /^\ufeff?(?:<\?xml version="1\.0" encoding="(?:UTF|utf)-8"(?: standalone="(?:yes|no)")?[ \t\r\n]*\?>[ \t\r\n]*)?(?:<!DOCTYPE plist (?:PUBLIC "[^"<>[\]]*"|SYSTEM) "[^"<>[\]]*"[ \t\r\n]*>[ \t\r\n]*)?/;
  var NAMED = new Map([["lt", "<"], ["gt", ">"], ["amp", "&"], ["quot", '"'], ["apos", "'"]]);
  // A Mac leaves out U+FEFF at the start of a text, and stops at a zero.
  function word(s){ need(!/[\0\ufeff\p{Cs}]/u.test(s), "a sign that a Mac reads differently"); return s; }
  function plain(s){
    need(!/&(?!#?\w{1,8};)/.test(s), "an unknown sign");              // at once, and not after millions of them
    return word(s.replace(/&([^;&]{0,12});?/g, function (all, name){
      var n = /^#(?:x([0-9a-fA-F]{1,6})|(\d{1,7}))$/.exec(name), code = n && (n[1] ? parseInt(n[1], 16) : +n[2]);
      need(all.slice(-1) === ";" && (NAMED.has(name) || code > 0 && code < 0x110000), "an unknown sign");
      return NAMED.get(name) || String.fromCodePoint(code);
    }));
  }
  function text(u, loose){
    var s = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(u), p = HEAD.exec(s)[0].length, count = 0, m;
    function take(re){ re.lastIndex = p; var x = re.exec(s); if (x) p = re.lastIndex; return x; }
    function gap(){                                                  // spaces and notes between the parts
      for (;;){
        take(/[ \t\r\n]+/y);
        if (!s.startsWith("<!--", p)) return;
        var end = s.indexOf("-->", p + 4);
        need(end >= 0, "a note that never ends");
        p = end + 3;
      }
    }
    function value(depth){
      need(++count <= CAP.items && depth < CAP.depth, "too much in one list");
      m = take(/<(dict|array|string|integer|real|true|false|date|data)(\s*\/)?>/y);
      need(m, "not a property list");
      var kind = m[1], empty = !!m[2], out, name;
      if (kind === "true" || kind === "false"){
        if (!empty) need(take(new RegExp("</" + kind + ">", "y")), "ends in the wrong place");
        return kind === "true";
      }
      if (kind === "dict"){
        out = new Map(); out.twice = new Set();
        if (empty) return out;
        for (;;){
          gap();
          if (take(/<\/dict>/y)) return out;
          m = take(/<key>([^<]*)<\/key>/y);
          need(m, "a setting without a name");
          name = plain(m[1]);
          need(loose || !out.has(name), "a setting named twice");
          gap(); var x = value(depth + 1);
          if (out.has(name) && (typeof x === "object" || x !== out.get(name))) out.twice.add(name);
          out.set(name, x);
        }
      }
      if (kind === "array"){
        out = [];
        if (empty) return out;
        for (;;){
          gap();
          if (take(/<\/array>/y)) return out;
          out.push(value(depth + 1));
        }
      }
      m = empty ? ["", ""] : take(new RegExp("([^<]*)</" + kind + ">", "y"));
      need(m, "ends in the wrong place");
      if (kind === "string") return plain(m[1]);
      if (kind === "data"){ need(!/[^A-Za-z0-9+/=\s]/.test(m[1]), "bad data"); return { data: m[1] }; }
      if (kind === "date") return { date: plain(m[1]) };
      need(kind === "integer" ? /^([+-]?\d{1,20}|0x[0-9a-fA-F]{1,16})$/.test(m[1]) : /^[+-]?[\d.]{1,40}(e[+-]?\d{1,3})?$/i.test(m[1]) && !isNaN(m[1]), "not a number");
      return Number(m[1]);
    }
    gap();
    need(take(/<plist(?: version="1\.0")?>/y), "not a property list");
    gap(); var all = value(0); gap();
    need(take(/<\/plist>[ \t\r\n]*/y), "ends in the wrong place");
    need(/^\0*$/.test(s.slice(p)), "something after the end");        
    return all;
  }
  function base64(data){ return Uint8Array.from(atob(data.data.replace(/\s+/g, "")), function (c){ return c.charCodeAt(0); }); }

  // ---------- Binary ----------
  function binary(u){
    need(u.length >= 41, "cut short");
    var d = view(u), end = u.length - 32, wide = u[end + 6], refs = u[end + 7], count = 0, seen = new Map(), sizes = new Map();
    function big(p){ need(!d.getUint32(p), "too big"); return d.getUint32(p + 4); }
    function number(p, n){ var x = 0; need(p + n <= end, "cut short"); for (var i = 0; i < n; i++) x = x * 256 + u[p + i]; return x; }
    var total = big(end + 8), top = big(end + 16), table = big(end + 24);
    need(wide >= 1 && wide <= 4 && refs >= 1 && refs <= 4 && total && total <= CAP.items && top < total && table >= 9 && table + total * wide === end, "a bad list of places");
    function value(id, depth){
      // Lists can share parts, and a few hundred bytes can say billions of things that way. So a
      // shared part counts in full each time.
      need(id < total && (count += sizes.get(id) || 1) <= CAP.items && depth < CAP.depth, "too much in one list");
      if (seen.has(id)) return seen.get(id);
      var before = count;
      var p = number(table + id * wide, wide), kind, n, out, i;
      need(p >= 8 && p < table, "a bad place");
      kind = u[p] >> 4; n = u[p++] & 15;
      if (kind === 0){ need(n === 8 || n === 9, "an unknown kind"); return n === 9; }
      if (kind === 1){ need(n <= 4 && p + (1 << n) <= table, "a bad number"); return n === 3 ? Number(d.getBigInt64(p)) : n === 4 ? Number(d.getBigInt64(p + 8)) : number(p, 1 << n); }
      if (kind === 2){ need((n === 2 || n === 3) && p + (1 << n) <= table, "a bad number"); return n === 2 ? d.getFloat32(p) : d.getFloat64(p); }
      if (kind === 3){ need(n === 3 && p + 8 <= table, "a bad date"); return { date: d.getFloat64(p) }; }
      need([4, 5, 6, 10, 13].indexOf(kind) >= 0, "an unknown kind");
      if (n === 15){ var w = u[p++]; need(w >> 4 === 1 && (w & 15) <= 2, "a bad size"); n = number(p, 1 << (w & 15)); p += 1 << (w & 15); }
      var size = kind === 6 ? n * 2 : kind === 10 ? n * refs : kind === 13 ? n * refs * 2 : n;
      need(p + size <= table, "cut short");
      var raw = u.subarray(p, p + size);
      if (kind === 4) out = { data: C.base64(raw) };
      else if (kind === 5){ need(!raw.some(function (b){ return !b || b > 126; }), "a letter out of place"); out = new TextDecoder().decode(raw); }
      else if (kind === 6){ out = word(new TextDecoder("utf-16be", { fatal: true, ignoreBOM: true }).decode(raw)); }
      else {
        seen.set(id, null);                                          // null: still being read, so a list inside itself ends here
        var at = function (k){ var x = value(number(p + k * refs, refs), depth + 1); need(x !== null, "a list inside itself"); return x; };
        if (kind === 10) for (out = [], i = 0; i < n; i++) out.push(at(i));
        else for (out = new Map(), out.twice = new Set(), i = 0; i < n; i++){
          var name = at(i);
          need(typeof name === "string" && !out.has(name), "a setting named twice");
          out.set(name, at(n + i));
        }
      }
      seen.set(id, out); sizes.set(id, count - before + 1);
      return out;
    }
    return value(top, 0);
  }

  root.PLIST = { parse: parse, bytes: base64 };
})(typeof window !== "undefined" ? window : globalThis);
