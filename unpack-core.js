/* unpack-core: the ways a disk image, or a file on it, can be packed. No DOM, no libraries,
   no network. sign-core.js must load first.

   Each of these takes packed bytes and the exact size they must unpack to, and gives back
   that many bytes or throws. A size, a count, or a distance in the packed bytes is checked
   before it is used, so nothing can write past the end or read what isn't there yet.

   The LZFSE and LZVN parts are based on Apple's lzfse. Copyright (c) 2015-2016, Apple Inc.
   All rights reserved. The license (BSD 3-Clause) is in NOTICE.md. */
(function (root) {
  "use strict";
  var C = root.SIGNCORE, need = C.need, view = C.view;
  var BAD = "the packed data is damaged";

  // ---------- zlib: the browser can do this one ----------
  async function zlib(u, size){
    var r = new Blob([u]).stream().pipeThrough(new DecompressionStream("deflate")).getReader(), out = new Uint8Array(size), at = 0, x;
    while (!(x = await r.read()).done){
      if (at + x.value.length > size){ r.cancel().catch(function (){}); need(false, BAD); }
      out.set(x.value, at); at += x.value.length;
    }
    need(at === size, BAD);
    return out;
  }

  // ---------- ADC: Apple's own, from before 2002 ----------
  function adc(u, size){
    var out = new Uint8Array(size), p = 0, q = 0, n, far;
    while (q < size){
      var b = u[p];
      need(p < u.length, BAD);
      if (b & 128){
        n = (b & 127) + 1;
        need(p + 1 + n <= u.length && q + n <= size, BAD);
        out.set(u.subarray(p + 1, p + 1 + n), q); p += 1 + n; q += n;
        continue;
      }
      if (b & 64){ need(p + 3 <= u.length, BAD); n = (b & 63) + 4; far = u[p + 1] * 256 + u[p + 2]; p += 3; }
      else { need(p + 2 <= u.length, BAD); n = (b >> 2) + 3; far = (b & 3) * 256 + u[p + 1]; p += 2; }
      q = again(out, q, far + 1, n);
    }
    need(p === u.length, BAD);
    return out;
  }
  // Writes `n` bytes that were already written `far` bytes ago. They may overlap.
  function again(out, q, far, n){
    need(far > 0 && far <= q && q + n <= out.length, BAD);
    for (var end = q + n; q < end; q++) out[q] = out[q - far];
    return q;
  }

  // ---------- bzip2 ----------
  var CRC_BZ = new Int32Array(256), CRC32 = new Int32Array(256);
  (function (){
    for (var i = 0; i < 256; i++){
      var a = i << 24, b = i, k;
      for (k = 0; k < 8; k++){ a = a << 1 ^ (a < 0 ? 0x04c11db7 : 0); b = b >>> 1 ^ (b & 1 ? 0xedb88320 : 0); }
      CRC_BZ[i] = a; CRC32[i] = b;
    }
  })();
  function crc32(u){
    var c = -1;
    for (var i = 0; i < u.length; i++) c = CRC32[(c ^ u[i]) & 255] ^ c >>> 8;
    return ~c >>> 0;
  }
  function bzip2(u, size){
    var out = new Uint8Array(size), q = 0, p = 0, hold = 0, have = 0, total = 0;
    function bits(n){
      while (have < n){ need(p < u.length, BAD); hold = (hold << 8 | u[p++]) & 0xffffffff; have += 8; }
      have -= n;
      return hold >>> have & (1 << n) - 1;
    }
    need(bits(16) === 0x425a && bits(8) === 0x68, BAD);
    var level = bits(8) - 48;
    need(level >= 1 && level <= 9, BAD);
    var tt = new Uint32Array(level * 100000);
    for (;;){
      var a = bits(24), b = bits(24), sum = (bits(16) << 16 | bits(16)) >>> 0;
      if (a === 0x177245 && b === 0x385090){ need(sum === total && q === size && p === u.length, BAD); return out; }
      need(a === 0x314159 && b === 0x265359 && !bits(1), BAD);
      var start = bits(24), map = bits(16), used = [], i, j, t;
      for (i = 0; i < 16; i++) if (map & 0x8000 >> i){ var low = bits(16); for (j = 0; j < 16; j++) if (low & 0x8000 >> j) used.push(i * 16 + j); }
      var groups = bits(3), picks = bits(15), alphabet = used.length + 2, order = [0, 1, 2, 3, 4, 5].slice(0, groups);
      need(used.length && groups >= 2 && groups <= 6 && picks, BAD);
      var picked = new Uint8Array(picks);
      for (i = 0; i < picks; i++){
        for (j = 0; bits(1); j++) need(j + 1 < groups, BAD);
        var g = order.splice(j, 1)[0]; order.unshift(g); picked[i] = g;
      }
      var tables = [];
      for (t = 0; t < groups; t++){
        var len = bits(5), lens = new Uint8Array(alphabet);
        for (i = 0; i < alphabet; i++){
          for (;;){ need(len >= 1 && len <= 20, BAD); if (!bits(1)) break; len += bits(1) ? -1 : 1; }
          lens[i] = len;
        }
        tables.push(codes(lens));
      }
      // the letters, with runs written as numbers in base 2, moved to the front as they are used
      var n = 0, run = 0, step = 1, counts = new Uint32Array(256), count = 0, at = 0, table = null;
      for (;;){
        if (!count){ need(at < picks, BAD); table = tables[picked[at++]]; count = 50; }
        count--;
        var code = 0, size2 = 0;
        do { need(++size2 <= 20, BAD); code = code << 1 | bits(1); } while (code > table.limit[size2]);
        var s = table.list[code - table.base[size2]];
        need(s !== undefined, BAD);
        if (s < 2){ run += step << s; step *= 2; need(run <= tt.length, BAD); continue; }
        if (run){
          var c = used[0];
          need(n + run <= tt.length, BAD);
          counts[c] += run;
          tt.fill(c, n, n += run); run = 0; step = 1;
        }
        if (s === alphabet - 1) break;
        var v = used.splice(s - 1, 1)[0];
        used.unshift(v); counts[v]++;
        need(n < tt.length, BAD);
        tt[n++] = v;
      }
      need(start < n, BAD);
      var from = new Uint32Array(256);
      for (i = 0, t = 0; i < 256; i++){ from[i] = t; t += counts[i]; }
      for (i = 0; i < n; i++) tt[from[tt[i] & 255]++] |= i << 8;
      // four of the same letter in a row are followed by how many more there are
      var next = tt[start] >>> 8, same = 0, last = -1, crc = -1, x;
      for (i = 0; i < n; i++){
        next = tt[next]; x = next & 255; next >>>= 8;
        if (same === 4){
          need(q + x <= size, BAD);
          for (j = 0; j < x; j++){ out[q++] = last; crc = crc << 8 ^ CRC_BZ[crc >>> 24 ^ last]; }
          same = 0; last = -1;
          continue;
        }
        same = x === last ? same + 1 : 1; last = x;
        need(q < size, BAD);
        out[q++] = x; crc = crc << 8 ^ CRC_BZ[crc >>> 24 ^ x];
      }
      need(~crc >>> 0 === sum, BAD);
      total = ((total << 1 | total >>> 31) ^ sum) >>> 0;
    }
  }
  // From the length of each letter's code to the codes: for each length, the highest code, and
  // what to take off a code to get its place in the list.
  function codes(lens){
    var limit = new Int32Array(22).fill(-1), base = new Int32Array(22), list = [], code = 0;
    for (var n = 1; n <= 20; n++){
      base[n] = code - list.length;
      for (var i = 0; i < lens.length; i++) if (lens[i] === n){ list.push(i); code++; }
      need(code <= 1 << n, BAD);
      limit[n] = code - 1;
      code <<= 1;
    }
    return { limit: limit, base: base, list: list };
  }

  // ---------- LZVN ----------
  // Unpacks into `out` from `q` up to `stop`. Based on Apple's lzfse, see NOTICE.md.
  function lzvn(u, p, end, out, q, stop){
    var far = 0, lit, match;
    for (;;){
      need(p < end, BAD);
      var b = u[p], low = b & 7;
      if (b === 6){ need(p + 8 <= end && q === stop, BAD); return p + 8; }
      if (b === 14 || b === 22){ p++; continue; }
      need(!(b < 64 && low === 6) && b >> 4 !== 7 && b >> 4 !== 13, BAD);
      lit = 0; match = 0;
      if (b >= 0xf0){
        if (b === 0xf0){ need(p + 2 <= end, BAD); match = u[p + 1] + 16; p += 2; } else { match = b & 15; p++; }
      } else if (b >= 0xe0){
        if (b === 0xe0){ need(p + 2 <= end, BAD); lit = u[p + 1] + 16; p += 2; } else { lit = b & 15; p++; }
      } else if (b >> 5 === 5){
        need(p + 3 <= end, BAD);
        lit = b >> 3 & 3; match = (low << 2 | u[p + 1] & 3) + 3; far = u[p + 1] >> 2 | u[p + 2] << 6; p += 3;
      } else {
        lit = b >> 6; match = (b >> 3 & 7) + 3;
        if (low === 6) p++;
        else if (low === 7){ need(p + 3 <= end, BAD); far = u[p + 1] | u[p + 2] << 8; p += 3; }
        else { need(p + 2 <= end, BAD); far = low << 8 | u[p + 1]; p += 2; }
      }
      need(p + lit <= end && q + lit + match <= stop, BAD);
      while (lit--) out[q++] = u[p++];
      if (match) q = again(out, q, far, match);
    }
  }

  // ---------- LZFSE ----------
  // Based on Apple's lzfse, see NOTICE.md.
  var L_EXTRA = [], L_BASE = [], M_EXTRA = [], M_BASE = [], D_EXTRA = [], D_BASE = [];
  (function (){
    function fill(extra, base, list){ var at = 0; list.forEach(function (n){ extra.push(n); base.push(at); at += 1 << n; }); }
    var one = new Array(16).fill(0), d = [];
    for (var i = 0; i < 64; i++) d.push(i >> 2);
    fill(L_EXTRA, L_BASE, one.concat(2, 3, 5, 8)); fill(M_EXTRA, M_BASE, one.concat(3, 5, 8, 11)); fill(D_EXTRA, D_BASE, d);
  })();
  var FREQ_BITS = [2, 3, 2, 5, 2, 3, 2, 8, 2, 3, 2, 5, 2, 3, 2, 14, 2, 3, 2, 5, 2, 3, 2, 8, 2, 3, 2, 5, 2, 3, 2, 14];
  var FREQ_VALUE = [0, 2, 1, 4, 0, 3, 1, 0, 0, 2, 1, 5, 0, 3, 1, 0, 0, 2, 1, 6, 0, 3, 1, 0, 0, 2, 1, 7, 0, 3, 1, 0];
  // Four numbers for each state: bits for the next state, what to add to them, extra bits, value.
  function states(freq, from, count, total, extra, base){
    var t = new Int32Array(total * 4), at = 0, zeros = Math.clz32(total);
    for (var i = 0; i < count; i++){
      var f = freq[from + i];
      if (!f) continue;
      need(at + f <= total, BAD);
      var k = Math.clz32(f) - zeros, cut = (2 * total >> k) - f;
      for (var j = 0; j < f; j++, at++){
        var few = j < cut;
        t[at * 4] = few ? k : k - 1; t[at * 4 + 1] = few ? (f + j << k) - total : j - cut << k - 1;
        t[at * 4 + 2] = extra ? extra[i] : 0; t[at * 4 + 3] = base ? base[i] : i;
      }
    }
    need(at === total, BAD);
    return t;
  }
  function lzfse(u, size){
    var out = new Uint8Array(size), d = view(u), p = 0, q = 0, lits = new Uint8Array(40000);
    function b(at, from, n){                                         // `n` bits of the 64 at `at`
      var lo = d.getUint32(at, true), hi = d.getUint32(at + 4, true);
      return (from >= 32 ? hi >>> from - 32 : from ? lo >>> from | hi << 32 - from : lo) & (1 << n) - 1;
    }
    for (;;){
      need(p + 4 <= u.length, BAD);
      var magic = d.getUint32(p, true), raw, i;
      if (magic === 0x24787662){ need(q === size && p + 4 === u.length, BAD); return out; }
      need(p + 12 <= u.length, BAD);
      raw = d.getUint32(p + 4, true);
      need(q + raw <= size, BAD);
      if (magic === 0x2d787662){                                     // not packed at all
        need(p + 8 + raw <= u.length, BAD);
        out.set(u.subarray(p + 8, p + 8 + raw), q); p += 8 + raw; q += raw;
        continue;
      }
      if (magic === 0x6e787662){
        var packed = d.getUint32(p + 8, true);
        need(p + 12 + packed <= u.length && lzvn(u, p + 12, p + 12 + packed, out, q, q + raw) === p + 12 + packed, BAD);
        p += 12 + packed; q += raw;
        continue;
      }
      need(magic === 0x32787662 && p + 32 <= u.length, BAD);
      var many = b(p + 8, 0, 20), litSize = b(p + 8, 20, 20), matches = b(p + 8, 40, 20), litSpare = 7 - b(p + 8, 60, 3);
      var s = [0, 10, 20, 30].map(function (x){ return b(p + 16, x, 10); }), lmdSize = b(p + 16, 40, 20), lmdSpare = 7 - b(p + 16, 60, 3);
      var head = d.getUint32(p + 24, true), sl = b(p + 24, 32, 10), sm = b(p + 24, 42, 10), sd = b(p + 24, 52, 10);
      need(head >= 32 && p + head + litSize + lmdSize <= u.length && many <= 40000 && !(many & 3) && many < raw + 4 && matches <= 10000 && sl < 64 && sm < 64 && sd < 256, BAD);
      var freq = new Uint16Array(360), from = p + 32, stop = p + head, hold = 0, have = 0;
      for (i = 0; i < 360; i++){
        while (from < stop && have <= 24){ hold = (hold | u[from++] << have) >>> 0; have += 8; }
        var x = hold & 31, n = FREQ_BITS[x];
        need(n <= have, BAD);
        freq[i] = n === 8 ? 8 + (hold >>> 4 & 15) : n === 14 ? 24 + (hold >>> 4 & 1023) : FREQ_VALUE[x];
        hold >>>= n; have -= n;
      }
      need(have < 8 && from === stop, BAD);
      var tl = states(freq, 0, 20, 64, L_EXTRA, L_BASE), tm = states(freq, 20, 20, 64, M_EXTRA, M_BASE), td = states(freq, 40, 64, 256, D_EXTRA, D_BASE);
      // Bits are taken from the end of each part back to its start.
      var base = stop, left = litSize * 8 - litSpare;
      var pull = function (n){
        left -= n;
        need(left >= 0, BAD);
        var o = base + (left >> 3);
        return (u[o] | u[o + 1] << 8 | u[o + 2] << 16 | u[o + 3] << 24) >>> (left & 7) & (1 << n) - 1;
      };
      if (many){
        var ts = states(freq, 104, 256, 1024);
        for (i = 0; i < many; i++){ var e = s[i & 3] * 4; lits[i] = ts[e + 3]; s[i & 3] = ts[e + 1] + pull(ts[e]); }
      }
      base = stop + litSize; left = lmdSize * 8 - lmdSpare;
      var used = 0, far = 0, end = q + raw;
      while (matches--){
        e = sl * 4; n = pull(tl[e] + tl[e + 2]); sl = tl[e + 1] + (n >> tl[e + 2]); var lit = tl[e + 3] + (n & (1 << tl[e + 2]) - 1);
        e = sm * 4; n = pull(tm[e] + tm[e + 2]); sm = tm[e + 1] + (n >> tm[e + 2]); var match = tm[e + 3] + (n & (1 << tm[e + 2]) - 1);
        e = sd * 4; n = pull(td[e] + td[e + 2]); sd = td[e + 1] + (n >> td[e + 2]); var dist = td[e + 3] + (n & (1 << td[e + 2]) - 1);
        far = dist || far;
        need(used + lit <= many && q + lit + match <= end, BAD);
        while (lit--) out[q++] = lits[used++];
        if (match) q = again(out, q, far, match);
      }
      need(q === end, BAD);
      p = stop + litSize + lmdSize;
    }
  }

  // ---------- LZMA, in the .xz form ----------
  // One stream with nothing but LZMA2 in it, which is what disk images hold.
  function xz(u, size){
    var out = new Uint8Array(size), d = view(u), p, q = 0, i;
    need(u.length >= 32 && d.getUint32(0) === 0xfd377a58 && d.getUint16(4) === 0x5a00 && !u[6] && u[7] < 16, BAD);
    need(crc32(u.subarray(6, 8)) === d.getUint32(8, true), BAD);
    var check = u[7], checkSize = check ? 4 << (check - 1) / 3 : 0;
    function number(){ var n = 0, m = 1, b; do { need(p < u.length && m < 2e14, BAD); b = u[p++]; n += (b & 127) * m; m *= 128; } while (b & 128); return n; }
    p = 12;
    while (u[p]){
      var from = p, end = p + u[p] * 4;
      need(end + 4 <= u.length && crc32(u.subarray(from, end)) === d.getUint32(end, true), BAD);
      var flags = u[p + 1];
      p += 2;
      need(!(flags & 0x3f), BAD);
      if (flags & 64) number();
      if (flags & 128) number();
      need(number() === 0x21 && number() === 1 && u[p++] <= 40, BAD);
      while (p < end) need(!u[p++], BAD);
      p = end + 4;
      var was = q, got = lzma2(u, p, out, q);
      p = got[0]; q = got[1];
      while (p - from & 3) need(!u[p++], BAD);
      need(p + checkSize <= u.length, BAD);
      if (check === 1) need(crc32(out.subarray(was, q)) === d.getUint32(p, true), BAD);
      p += checkSize;
    }
    need(q === size, BAD);
    // the list of blocks and the end mark
    var list = p++, blocks = number();
    for (i = 0; i < blocks * 2; i++) number();
    while (p - list & 3) need(!u[p++], BAD);
    need(p + 16 === u.length && crc32(u.subarray(list, p)) === d.getUint32(p, true) && d.getUint16(u.length - 2) === 0x595a, BAD);
    return out;
  }
  function lzma2(u, p, out, q){
    var probs = new Uint16Array(1846 + 768 * 16), lc = 0, lp = 0, pb = 0, state = 0, rep = [0, 0, 0, 0], start = q, fresh = true, ready = false;
    var range, code, end;
    function reset(){ probs.fill(1024); state = 0; rep = [0, 0, 0, 0]; }
    function bit(i){
      var pr = probs[i], bound = (range >>> 11) * pr, b;
      if (code < bound){ range = bound; probs[i] = pr + (2048 - pr >> 5); b = 0; }
      else { range -= bound; code -= bound; probs[i] = pr - (pr >> 5); b = 1; }
      if (range < 16777216){ need(p < end, BAD); range = range * 256 >>> 0; code = (code << 8 | u[p++]) >>> 0; }
      return b;
    }
    function tree(i, n){ var m = 1; for (var k = 0; k < n; k++) m = m << 1 | bit(i + m); return m - (1 << n); }
    function back(i, n){ var m = 1, v = 0; for (var k = 0; k < n; k++){ var b = bit(i + m); m = m << 1 | b; v |= b << k; } return v; }
    function direct(n){
      var v = 0;
      while (n--){
        range >>>= 1;
        var b = code >= range ? 1 : 0;
        if (b) code -= range;
        v = v * 2 + b;
        if (range < 16777216){ need(p < end, BAD); range = range * 256 >>> 0; code = (code << 8 | u[p++]) >>> 0; }
      }
      return v;
    }
    // Where each kind of number has its odds: 0 match, 192 rep, 204 rep0, 216 rep1, 228 rep2,
    // 240 rep0 long, 432 distance slot, 688 distance, 802 low bits, 818 and 1332 lengths, 1846 letters.
    function length(i, spot){
      if (!bit(i)) return 2 + tree(i + 2 + (spot << 3), 3);
      if (!bit(i + 1)) return 10 + tree(i + 130 + (spot << 3), 3);
      return 18 + tree(i + 258, 8);
    }
    for (;;){
      need(p < u.length, BAD);
      var c = u[p++];
      if (!c) return [p, q];
      if (c < 128){                                                  // not packed
        need(c <= 2 && (c === 1 || !fresh) && p + 2 <= u.length, BAD);
        var n = u[p] * 256 + u[p + 1] + 1;
        p += 2;
        need(p + n <= u.length && q + n <= out.length, BAD);
        if (c === 1) start = q;
        out.set(u.subarray(p, p + n), q); p += n; q += n; fresh = false;
        continue;
      }
      need(p + 5 <= u.length, BAD);
      var stop = q + (c & 31) * 65536 + u[p] * 256 + u[p + 1] + 1, how = c >> 5 & 3, last = p + 4 + u[p + 2] * 256 + u[p + 3] + 1;
      p += 4;
      if (how === 3) start = q; else need(!fresh, BAD);
      fresh = false;
      if (how >= 2){
        var props = u[p++]; last++;
        need(props < 225, BAD);
        lc = props % 9; props = (props - lc) / 9; lp = props % 5; pb = (props - lp) / 5;
        need(lc + lp <= 4, BAD);
        ready = true;
      }
      need(ready, BAD);
      if (how) reset();
      need(last <= u.length && last - p >= 5 && stop <= out.length && !u[p], BAD);
      code = (u[p + 1] << 24 | u[p + 2] << 16 | u[p + 3] << 8 | u[p + 4]) >>> 0; range = 0xffffffff; p += 5; end = last;
      while (q < stop){
        var spot = q - start & (1 << pb) - 1, len;
        if (!bit((state << 4) + spot)){
          var from = 1846 + 768 * (((q - start & (1 << lp) - 1) << lc) + (q > start ? out[q - 1] >> 8 - lc : 0)), m = 1;
          if (state >= 7){
            var match = out[q - rep[0] - 1];
            do { var mb = match >> 7 & 1, b = bit(from + (1 + mb << 8) + m); match <<= 1; m = m << 1 | b; if (mb !== b) break; } while (m < 256);
          }
          while (m < 256) m = m << 1 | bit(from + m);
          out[q++] = m;
          state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
          continue;
        }
        if (!bit(192 + state)){
          len = length(818, spot);
          state = state < 7 ? 7 : 10;
          var slot = tree(432 + (Math.min(len - 2, 3) << 6), 6), far = slot;
          if (slot >= 4){
            var low = (slot >> 1) - 1;
            far = (2 | slot & 1) * Math.pow(2, low);
            far += slot < 14 ? back(687 + far - slot, low) : direct(low - 4) * 16 + back(802, 4);
          }
          rep = [far, rep[0], rep[1], rep[2]];
        } else {
          if (!bit(204 + state)){
            if (!bit(240 + (state << 4) + spot)){
              state = state < 7 ? 9 : 11;
              q = copy(1);
              continue;
            }
          } else if (!bit(216 + state)) rep = [rep[1], rep[0], rep[2], rep[3]];
          else if (!bit(228 + state)) rep = [rep[2], rep[0], rep[1], rep[3]];
          else rep = [rep[3], rep[0], rep[1], rep[2]];
          len = length(1332, spot);
          state = state < 7 ? 8 : 11;
        }
        q = copy(len);
      }
      need(p === last && code === 0, BAD);
    }
    function copy(n){ need(q + n <= stop && rep[0] < q - start, BAD); return again(out, q, rep[0] + 1, n); }
  }

  root.UNPACK = { zlib: zlib, adc: adc, bzip2: bzip2, lzfse: lzfse, lzvn: lzvn, xz: xz, crc32: crc32 };
})(typeof window !== "undefined" ? window : globalThis);
