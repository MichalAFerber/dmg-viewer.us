(function(){
  "use strict";
  var doc = document, root = doc.documentElement, body = doc.body;
  function id(x){ return doc.getElementById(x); }
  function el(tag, cls, text){ var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  var empty     = id("empty");
  var exampleRow= id("exampleRow");
  var dataView  = id("dataView");
  var fileInput = id("fileInput");
  var overlay   = id("dropOverlay");
  var toastEl   = id("toast");
  var docTitle  = id("docTitle");
  var hoverZone = id("hoverZone");
  var bgPicker  = id("bgPicker");
  var themeColor= id("themeColor");
  var footerEl  = id("footer");
  var topbar    = doc.querySelector(".topbar");
  var brandIcon = id("brandIcon");

  var favLink = doc.querySelector('link[rel="icon"]');
  if (brandIcon && favLink) brandIcon.src = favLink.href;

  var BASE_TITLE = "DMG Viewer";

  var currentName = "", turn = 0;
  var toastTimer = null;

  // Accepted file types (this viewer only).
  // The last three can't be read, and the page says why.
  var ACCEPT_EXT = { dmg:1, sparseimage:1, sparsebundle:1, dmgpart:1 };

  // ---------- Family router data (§6.10) — shared across the whole family ----------
      /* FV-MAP-START — generated from family-map.json (canonical); deep-equality enforced by the harness */
    var FAMILY = {
      apk:      { domain:"apk-viewer.us"       , label:"APK Viewer"       , kind:"an Android app" },
      audio:    { domain:"audio-viewer.us"     , label:"Audio Viewer"     , kind:"an audio file" },
      cert:     { domain:"cert-viewer.us"      , label:"Cert Viewer"      , kind:"a certificate" },
      data:     { domain:"data-viewer.us"      , label:"Data Viewer"      , kind:"a data file" },
      dmg:      { domain:"dmg-viewer.us"       , label:"DMG Viewer"       , kind:"a Mac disk image" },
      docx:     { domain:"docx-viewer.us"      , label:"DOCX Viewer"      , kind:"a Word document" },
      eml:      { domain:"eml-viewer.us"       , label:"EML Viewer"       , kind:"an email file" },
      epub:     { domain:"epub-viewer.us"      , label:"EPUB Viewer"      , kind:"an e-book" },
      exe:      { domain:"exe-viewer.us"       , label:"EXE Viewer"       , kind:"a Windows program" },
      html:     { domain:"html-viewer.us"      , label:"HTML Viewer"      , kind:"a web or source-code file" },
      image:    { domain:"image-viewer.us"     , label:"Image Viewer"     , kind:"an image" },
      log:      { domain:"log-viewer.us"       , label:"Log Viewer"       , kind:"a log file" },
      markdown: { domain:"markdown-viewer.us"  , label:"Markdown Viewer"  , kind:"a Markdown or text file" },
      pdf:      { domain:"pdf-viewer.us"       , label:"PDF Viewer"       , kind:"a PDF" },
      pptx:     { domain:"pptx-viewer.us"      , label:"PPTX Viewer"      , kind:"a presentation" },
      pub:      { domain:"pub-viewer.us"       , label:"PUB Viewer"       , kind:"a Publisher file" },
      sheets:   { domain:"sheets-viewer.us"    , label:"Sheets Viewer"    , kind:"a spreadsheet" },
      video:    { domain:"video-viewer.us"     , label:"Video Viewer"     , kind:"a video" }
    };
    var FAMILY_HUB = "file-viewer.us";
    var FAMILY_NAMES = {"robots.txt":"html"};
    var FAMILY_MAP = {
      // apk
      apk:"apk",
      // dmg
      dmg:"dmg",
      // exe
      exe:"exe", dll:"exe",
      // sheets
      "123":"sheets", xlsx:"sheets", xlsm:"sheets", xlsb:"sheets", xls:"sheets", xlt:"sheets", xltx:"sheets", xltm:"sheets",
      xlam:"sheets", ods:"sheets", fods:"sheets", dif:"sheets", prn:"sheets", dbf:"sheets", numbers:"sheets", xlml:"sheets",
      wk1:"sheets", wk3:"sheets", wks:"sheets", et:"sheets", uos:"sheets",
      // cert
      pem:"cert", crt:"cert", cer:"cert", der:"cert", csr:"cert", cert:"cert", p7b:"cert", p12:"cert",
      pfx:"cert",
      // data
      json:"data", jsonc:"data", json5:"data", jsonld:"data", ndjson:"data", yaml:"data", yml:"data", toml:"data",
      csv:"data", tsv:"data", xml:"data", rss:"data", atom:"data", graphql:"data", gql:"data",
      // docx
      docx:"docx", docm:"docx", dotx:"docx", dotm:"docx", doc:"docx", dot:"docx", rtf:"docx", odt:"docx",
      // eml
      eml:"eml", mbox:"eml", emlx:"eml", msg:"eml",
      // epub
      epub:"epub",
      // html
      html:"html", htm:"html", xhtml:"html", xht:"html", shtml:"html", shtm:"html", stm:"html", hta:"html",
      mhtml:"html", mht:"html", css:"html", scss:"html", sass:"html", less:"html", styl:"html", pcss:"html",
      postcss:"html", js:"html", mjs:"html", cjs:"html", jsx:"html", ts:"html", mts:"html", cts:"html",
      tsx:"html", coffee:"html", htaccess:"html", htpasswd:"html", env:"html", ini:"html", conf:"html", webmanifest:"html",
      map:"html", php:"html", phtml:"html", asp:"html", aspx:"html", ascx:"html", cshtml:"html", vbhtml:"html",
      jsp:"html", jspx:"html", cfm:"html", erb:"html", rhtml:"html", ejs:"html", hbs:"html", handlebars:"html",
      mustache:"html", njk:"html", liquid:"html", jinja:"html", j2:"html", twig:"html", pug:"html", jade:"html",
      haml:"html", slim:"html", vue:"html", svelte:"html", astro:"html",
      // image
      png:"image", jpg:"image", jpeg:"image", jpe:"image", jfif:"image", gif:"image", webp:"image", avif:"image",
      svg:"image", svgz:"image", bmp:"image", dib:"image", ico:"image", cur:"image", tif:"image", tiff:"image",
      tga:"image", targa:"image", icb:"image", vda:"image", vst:"image", qoi:"image", pcx:"image", ppm:"image",
      pgm:"image", pbm:"image", pnm:"image", pam:"image", ff:"image", dds:"image", heic:"image", heif:"image",
      jxl:"image", psd:"image",
      // log
      log:"log", out:"log", err:"log", trace:"log", syslog:"log",
      // markdown
      md:"markdown", markdown:"markdown", mdx:"markdown", txt:"markdown", rst:"markdown", adoc:"markdown",
      // pdf
      pdf:"pdf",
      // pptx
      pptx:"pptx", pptm:"pptx", ppsx:"pptx", ppsm:"pptx", potx:"pptx", potm:"pptx", ppt:"pptx",
      // pub
      pub:"pub",
      // audio
      mp3:"audio", wav:"audio", flac:"audio", m4a:"audio", aac:"audio", ogg:"audio", oga:"audio", opus:"audio",
      weba:"audio", mka:"audio", aif:"audio", aiff:"audio", wma:"audio", mid:"audio", midi:"audio",
      // video
      webm:"video", mp4:"video", m4v:"video", ogv:"video", mov:"video", mkv:"video", avi:"video", wmv:"video"
    };
    /* FV-MAP-END */
  var FAMILY_ORIGINS = Object.keys(FAMILY).map(function (k) { return "https://" + FAMILY[k].domain; })
    .concat("https://" + FAMILY_HUB);
  var DOMAIN = "dmg-viewer.us";
  var clean = SIGNCORE.clean;
  // The name of a file or in a link. A stranger can choose it, so it is cleaned and kept short.
  function short(name, max){ return clean(name, max || 100); }

  function extOf(name){ var m = /\.([a-z0-9_]+)$/i.exec(name || ""); return m ? m[1].toLowerCase() : ""; }
  function isAccepted(name){
    if (!name) return true;
    var base = String(name).toLowerCase().split("/").pop().split("\\").pop();
    return ACCEPT_EXT[extOf(base)] === 1;
  }
  function toast(msg){
    toastEl.textContent = msg; toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ toastEl.classList.remove("show"); }, 2200);
  }

  // ---------- Building blocks. File text goes in by textContent only, never as HTML ----------
  function kv(label, value, mono){
    if (value == null || value === "") return null;
    var row = el("div", "cv-row");
    var cell = el("span", "cv-v" + (mono ? " mono" : ""));
    String(value).split(/(?<=[a-z][./])/i).forEach(function(part, i){ if (i) cell.appendChild(el("wbr")); cell.append(part); });   // break a long name after a dot first
    row.append(el("span", "cv-k", label), cell);
    return row;
  }
  function section(title){
    var s = el("section", "cert-sec");
    s.appendChild(el("h2", "cert-sec-h", title));
    for (var i = 1; i < arguments.length; i++) if (arguments[i]) s.appendChild(arguments[i]);
    return s;
  }
  function note(text){ return text ? el("p", "fx-note", text) : null; }
  function chips(items){
    var box = el("div", "cert-chips");
    items.forEach(function(t){ box.appendChild(el("span", "cert-chip", t)); });
    return items.length ? box : null;
  }
  function size(n){
    return n < 1000 ? n + " bytes" : n < 1e6 ? Math.round(n / 1000) + " KB" : n < 1e9 ? (n / 1e6).toFixed(1) + " MB" : (n / 1e9).toFixed(1) + " GB";
  }

  // The part of a version that looks like one: "1.4.2" from "Release 1.4.2 (beta)". The rest is
  // whatever the maker typed, and next to the badge it could pass for this page's own words.
  function version(text){
    var m = /^(?:(?:release|version|ver\.?|v\.?)\s*)?(\d{1,10}(?:\.\d{1,10}){0,5}(?:[-.]?(?:alpha|beta|rc|dev|pre|[a-z])\.?\d{0,4})?)(?!\.?\w)/i.exec((text || "").replace(/\s*,\s*/g, "."));
    return m ? "Version " + m[1] + " · " : "";
  }

  // ---------- The badge ----------
  // Gray, never green: a match proves that the main program is unchanged, and says nothing about
  // whether the app is safe. Red only for something that was changed after signing.
  var BADGE = {
    checking: "Checking the signature…", unchanged: "Main program unchanged since signed", changed: "Changed after signing",
    unsigned: "Not signed", adhoc: "Signed without a name", unchecked: "Signature not checked", unread: "Not checked"
  };
  function badge(){ var b = el("span", "cert-badge na"); b.setAttribute("role", "status"); return b; }
  function setBadge(b, state, part){
    b.className = "cert-badge " + (state === "changed" ? "bad" : "na");
    b.textContent = BADGE[state] + (part ? " " + part : "");
  }

  // ---------- The page for one file ----------
  function count(n, one, many){ return n.toLocaleString("en-US") + " " + (n === 1 ? one : many); }
  function ask(title, text, reasons){
    var r = el("div", "fx-ask"), what = el("span", "", text + (reasons.length ? ". It says: " + reasons.map(function(x){ return "“" + short(x, 200) + "”"; }).join(" ") : ""));
    r.append(el("b", "", title), what);
    return r;
  }
  function summary(icon, title, line, mark, first){
    var box = el("div", "cert-summary"), head = el("div", "fx-top"), words = el("div", "fx-words");
    if (icon){ var img = el("img"); img.alt = ""; img.src = icon; img.addEventListener("error", function(){ img.remove(); }); head.appendChild(img); }
    words.append(el(first ? "h1" : "h2", "cert-cn", title), el("div", "cert-subline", line));
    head.appendChild(words);
    box.appendChild(head);
    if (mark) box.appendChild(mark);
    return box;
  }
  function unknown(x){ return x === undefined ? "Couldn’t tell" : short(x, 200); }
  function macs(app){
    var names = Array.from(new Set((app.program || []).map(function(s){ return s.name; })));
    if (!names.length) return "Couldn’t tell";
    var both = names.indexOf("Apple silicon") >= 0 && names.indexOf("Intel") >= 0;   // the new kind first
    if (both) names = ["Apple silicon", "Intel"].concat(names.filter(function(n){ return n !== "Apple silicon" && n !== "Intel"; }));
    return "Macs with " + (names.length < 3 ? names.join(" or ") : names.slice(0, -1).join(", ") + ", or " + names[names.length - 1]);
  }
  // The oldest macOS: what the app says, against what its program was built for. The newer counts.
  function macos(app){
    var list = app.needs, lines = [], out = { value: "Couldn’t tell", notes: [] }, blank = false;
    if (!list.length || list.some(function(n){ return n.says === undefined || n.built === undefined || !n.says && !n.built; })) return out;
    list.forEach(function(n){
      var most = !n.built || n.says && !DMGCORE.older(n.says, n.built) ? n.says : n.built;
      lines.push([most, n.name]);
      if (!n.says) blank = true;
      else if (n.built && n.built !== n.says) out.notes.push("The app says macOS " + n.says + (list.length > 1 ? " for " + n.name : "") + ", but its main program was built for macOS " + n.built + ".");
    });
    var same = lines.every(function(l){ return l[0] === lines[0][0]; });
    out.value = same ? "macOS " + lines[0][0] + " or newer" : lines.map(function(l){ return "macOS " + l[0] + " or newer on " + l[1]; }).join(", or ");
    if (blank) out.notes.push("The app doesn’t say which macOS it needs. This comes from its main program.");
    return out;
  }
  // `checked` once the signature was checked. Until then, nobody knows what the list is worth.
  function permissions(a, checked){
    var box = section("What it can ask for");
    if (a.partial) box.appendChild(note("This page couldn’t check the list in the app’s signature, so this may not be all."));
    if (checked && a.box === true) box.appendChild(note("macOS keeps this app to its own files, the ones you open with it, and what’s listed here."));
    if (checked && a.box === false) box.appendChild(note("macOS doesn’t keep this app to its own files. It can read and change most of yours. For some folders, such as Documents, macOS asks you first."));
    a.items.forEach(function(x){ box.appendChild(ask(x.title, x.text, x.reasons)); });
    if (!a.items.length && !a.rest.length) box.appendChild(note("This page found no requests in this app."));
    if (a.rest.length){
      var more = el("details", "fx-more"), names = el("ul", "fx-list");
      more.appendChild(el("summary", "", a.items.length ? "Plus " + a.rest.length + " more, listed by name." : a.rest.length + ", listed by name."));
      a.rest.slice(0, 1000).forEach(function(n){ names.appendChild(el("li", "", short(n, 200))); });
      if (a.rest.length > 1000) names.appendChild(el("li", "", "And " + (a.rest.length - 1000) + " more, not shown here."));
      more.appendChild(names); box.appendChild(more);
    }
    box.appendChild(note("An app can ask for more once it’s open, such as screen recording or full disk access, and this file wouldn’t show it. Smaller programs inside the app can have lists of their own."));
    return box;
  }
  // Puts one app on the page, and returns the parts that wait for the signature.
  function renderApp(app, first){
    var title = short(app.title) || "Mac app", unseen = app.hidden ? note("This app is hidden, so you wouldn’t see it when you open the disk image.") : "", mark = badge(), where = app.where.length ? short(app.where.join("/"), 200) : "";
    if (app.bad){
      setBadge(mark, "unread");
      var lost = summary("", title, "Mac app", mark, first);
      lost.append(note(app.bad), unseen);
      if (where) lost.appendChild(note("It’s in the folder “" + where + "”."));
      dataView.appendChild(lost);
      return null;
    }
    var grid = el("div", "cert-grid"), left = el("div", "fx-col"), about, signed = section("Signed by", note("Checking…")), can = permissions(app.asks, false), ticket = section("Apple’s notarization", note("Checking…")), needs = macos(app), named = short(app.info.name, 200);
    setBadge(mark, "checking");
    dataView.append(summary(app.icon, title, version(app.info.version) + "Mac app", mark, first), grid);
    mark.after(unseen);
    about = section("App",
      app.info.name === undefined || named !== title ? kv("Name", unknown(app.info.name)) : null,
      kv("App ID", unknown(app.info.id)), kv("Version", unknown(app.info.version)), kv("Needs", needs.value), kv("Made for", app.script ? "Couldn’t tell. It starts with a script." : macs(app)),
      kv("In the folder", where));
    needs.notes.forEach(function(n){ about.appendChild(note(n)); });
    if ((app.program || []).length === 1 && app.program[0].name === "Intel") about.appendChild(note("A Mac with Apple silicon needs Apple’s Rosetta to run it."));
    left.append(signed, ticket, about); grid.append(left, can);
    return { badge: mark, signed: signed, ticket: ticket, can: can };
  }
  var NOTE = {
    developer: "Apple gave this developer the certificate. This page checked that with Apple’s own key. It didn’t check whether the certificate has run out, and it can’t tell whether Apple has canceled it. A signature says who signed an app, not what it does.",
    apple: "Apple gave out this certificate, but not for sharing apps this way. Macs may refuse to open the app.",
    none: "This page couldn’t trace this certificate to Apple, so anyone could have typed this name. macOS warns about apps like this.",
    changed: "This app was changed after it was signed. Don’t open it. Get a new copy from its maker.",
    unsigned: "Nobody signed this app, so it doesn’t show who made it. macOS warns about apps like this.",
    adhoc: "This app is signed, but without a name, so it doesn’t show who made it. macOS warns about apps like this.",
    unchecked: "This page couldn’t check the signature. It may be damaged, or of a kind this page doesn’t know."
  };
  var TICKET = {
    match: ["Attached. It names this app.", "Apple’s computers looked this app over for known malware before they gave out the ticket. That doesn’t prove there is none. Apple can also take a ticket back, and this page can’t see that."],
    image: ["Attached to the disk image. It names this app."],
    other: ["Attached, but it doesn’t name this app."],
    unread: ["There is one, but this page couldn’t check it."],
    none: ["Not attached", "That doesn’t mean something is wrong. Apple may still have a ticket for this app. A Mac asks Apple, and this page can’t."]
  };
  TICKET.image[1] = TICKET.match[1];
  function signer(sig){
    return [kv(sig.trust === "none" ? "Name typed" : "Developer", unknown(sig.name) || "No name given"), kv("Team ID", sig.team), kv("Certificate from", sig.trust === "none" ? "" : "Apple")];
  }
  function renderSignature(part, app, sig){
    var box = section("Signed by"), named = sig.state === "unchanged", t = TICKET[sig.ticket], ticket = section("Apple’s notarization");
    if (named) signer(sig).forEach(function(r){ if (r) box.appendChild(r); });
    box.appendChild(note(app.script ? "This app starts with a script and not a program. This page can’t check how a script was signed." : NOTE[named ? sig.trust : sig.state]));
    if (named || sig.state === "adhoc") box.appendChild(note("With the main program, this page checked the app’s settings and the list of what it can ask for."));
    ticket.appendChild(kv("Ticket", sig.state === "changed" && /match|image/.test(sig.ticket) ? "The ticket is for the app before it was changed." : t[0]));
    if (sig.ticket === "none" && (sig.state === "unsigned" || sig.state === "adhoc" || named && sig.trust !== "developer")) ticket.appendChild(note("Apple gives a ticket only to apps signed with its Developer ID certificate, and this one isn’t."));
    else if (t[1] && sig.state !== "changed") ticket.appendChild(note(t[1]));
    setBadge(part.badge, sig.state);
    part.signed.replaceWith(box); part.ticket.replaceWith(ticket); part.can.replaceWith(permissions(sig.asks, true));
    if (named || sig.state === "adhoc") part.badge.after(note("This page checked only the main program. It didn’t check the app’s other files, so one of them could have been changed."));
  }

  var KIND = { app: "App", installer: "Installer", script: "Script", shortcut: "Shortcut", folder: "Folder", file: "File", other: "Other" };
  var KINDS = Object.keys(KIND);                                     // what a visitor would open comes first
  function called(x){ return (short(x.name) || "(a blank name)") + (x.to ? " → " + (short(x.to) || "?") : ""); }
  // The disk image itself, and everything at the top of it.
  function renderImage(f, first){
    var shown = f.top.filter(function(x){ return !x.hidden; }), hidden = f.top.filter(function(x){ return x.hidden; }), grid = el("div", "cert-grid"), signed = section("The disk image", note("Checking…")), list;
    if (first){
      dataView.append(summary("", short(f.name) || "Disk image", "Mac disk image", null, true));
      dataView.lastChild.appendChild(note(f.top.some(function(x){ return x.kind === "installer"; }) ? "This disk image has an installer and no app. This page can’t read installers." : "This page found no app in this disk image."));
    }
    dataView.appendChild(grid);
    list = section("In the disk image");
    shown.sort(function(a, b){ return KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind); });
    shown.slice(0, 100).forEach(function(x){ list.appendChild(kv(KIND[x.kind], called(x))); });
    if (shown.length > 100) list.appendChild(note("And " + count(shown.length - 100, "more thing", "more things") + ", not shown here."));
    if (!shown.length) list.appendChild(note("Nothing you would see."));
    if (hidden.length) list.appendChild(kv("Hidden", hidden.slice(0, 50).map(called).join(", ") + (hidden.length > 50 ? ", and " + (hidden.length - 50) + " more" : "")));
    grid.append(signed, list);
    if (f.more.length) grid.appendChild(section("More apps", note("This page reads the first " + f.apps.length + " apps. It didn’t read " + (f.more.length === 1 ? "this one" : "these") + "."),
      chips(f.more.slice(0, 200).map(function(n){ return short(n) || "(a blank name)"; })), note(f.more.length > 200 ? "And " + (f.more.length - 200) + " more, not shown here." : "")));
    return signed;
  }
  var IMAGE = {
    unchanged: "The disk image is unchanged since it was signed, so nothing in it has changed since then.",
    unsigned: "Nobody signed the disk image itself. Many makers sign only the app.",
    adhoc: "The disk image is signed, but without a name.",
    unchecked: "This page couldn’t check the signature of the disk image."
  };
  function renderImageSignature(old, f, sig){
    var box = section("The disk image"), t = TICKET[sig.ticket][0], broken = "This disk image was changed after it was signed. Don’t use it. Get a new copy from its maker.";
    if (sig.state === "changed"){
      var mark = badge(); setBadge(mark, "changed"); box.appendChild(mark); box.appendChild(note(broken));
      var top = el("p", "fx-alert", broken); top.setAttribute("role", "alert"); dataView.prepend(top);
    }
    [kv("Name", short(f.name)), kv("File size", size(f.size))].forEach(function(r){ if (r) box.appendChild(r); });
    if (sig.state === "unchanged") signer(sig).forEach(function(r){ if (r) box.appendChild(r); });
    if (sig.state === "unchanged" && sig.ticket !== "none") box.appendChild(kv("Apple’s ticket", t.replace("this app", "this disk image")));
    if (IMAGE[sig.state]) box.appendChild(note(IMAGE[sig.state]));
    if (sig.state === "unchanged" && sig.trust === "none") box.appendChild(note("This page couldn’t trace this certificate to Apple, so anyone could have typed this name."));
    old.replaceWith(box);
  }

  // The example. We made it up: there is no such app, maker, or file, and nothing to download.
  var EXAMPLE = {
    facts: {
      size: 2412544, name: "Paint Mixer", more: [], top: [{ kind: "app", name: "Paint Mixer.app" }, { kind: "shortcut", name: "Applications", to: "/Applications" }, { kind: "file", name: "Read me.txt" }, { kind: "file", name: ".DS_Store", hidden: true }],
      apps: [{
        title: "Paint Mixer", where: [], bad: null, info: { name: "Paint Mixer", id: "com.example.paintmixer", version: "2.1" }, program: [{ name: "Intel" }, { name: "Apple silicon" }],
        needs: [{ name: "Intel", says: "13", built: "13" }, { name: "Apple silicon", says: "13", built: "13" }],
        icon: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M14 24h36l-4 32H18z" fill="#94a3b8"/><ellipse cx="32" cy="24" rx="18" ry="7" fill="#e2e8f0"/><ellipse cx="32" cy="24" rx="14" ry="5" fill="#db2777"/><path d="M40 24c0 9 6 6 6 14a4 4 0 0 1-8 0c0-5 2-7 2-14z" fill="#db2777"/><path d="M16 24C16 2 48 2 48 24" fill="none" stroke="#64748b" stroke-width="3"/></svg>'),
        asks: { box: true, partial: false, rest: ["com.apple.security.files.user-selected.read-write"], items: [{ title: "Camera", text: "Take pictures and video", reasons: ["Paint Mixer uses the camera to match a color."] }, { title: "Photos", text: "See or add to your photos", reasons: ["Paint Mixer can take colors from your photos."] }] }
      }]
    },
    app: { state: "unchanged", trust: "developer", name: "Example Paint Company", team: "EXAMPLE123", ticket: "match" },
    image: { state: "unchanged", trust: "developer", name: "Example Paint Company", team: "EXAMPLE123", ticket: "match" }
  };

  // Shows a page as text, one fact to a line, for the Copy button.
  function asText(){
    var out = [];
    dataView.querySelectorAll(".cert-cn, .cert-subline, .cert-badge, .fx-example, .fx-alert, .cert-sec-h, .cv-row, .fx-ask, .cert-chips, .fx-list li, .fx-note").forEach(function(n){
      if (n.matches(".cert-sec-h")) out.push("");
      out.push(n.matches(".cv-row, .fx-ask") ? n.firstChild.textContent + ": " + n.lastChild.textContent
        : n.matches(".cert-chips") ? Array.from(n.children, function(c){ return c.textContent; }).join(", ") : n.textContent);
    });
    return out.join("\n");
  }

  // Put the loaded file's name in the address (#name=), so a bookmarked or shared link says
  // what was being viewed. It goes after the "#" because a browser never sends that part to
  // the server. The name becomes a stranger's words again the moment it is read back (see the
  // on-load block near the bottom of this script), and that path must stay textContent-only.
  function syncLinkName(name){
    history.replaceState(null, "", location.pathname + location.search + (name ? "#name=" + encodeURIComponent(short(name)) : ""));
  }

  function startView(name){
    currentName = name;
    empty.hidden = true; exampleRow.hidden = true;
    docTitle.textContent = short(name) || BASE_TITLE;
    doc.title = short(name) ? short(name) + " — " + BASE_TITLE : BASE_TITLE;
    body.classList.add("viewing");
    dataView.hidden = false; dataView.textContent = ""; dataView.scrollTop = 0;
    dataView.focus({ preventScroll: true });
    revealHeader();
  }
  function notice(title, message){
    var box = el("div", "cert-notice");
    box.append(el("h1", "cert-notice-title", title), el("p", "", message));
    dataView.textContent = ""; dataView.appendChild(box);
  }
  // This page unpacks and checks files with parts of the browser that arrived in 2023.
  function canRead(){
    try { new DecompressionStream("deflate-raw"); return !!window.crypto.subtle; } catch (e){ return false; }
  }
  async function show(file){
    var mine = ++turn, facts, parts, image, sig;                      // a newer file, or Clear, makes this one stale
    function live(){ if (mine !== turn) throw new Error("stale"); }
    syncLinkName(file.name);
    startView(file.name || "");
    if (!canRead()){ notice("This browser is too old", "It can’t unpack this kind of file. Update it, or try another browser."); return; }
    if (/\.sparsebundle$/i.test(file.name)){ notice("Can’t show this file", DISK.SPARSE); return; }   // a folder, on a Mac
    dataView.appendChild(el("p", "fx-wait", "Reading the disk image…"));
    try { facts = await DMGCORE.open(file, live); }
    catch (e){
      if (mine === turn) notice("Can’t show this file", e.say || (e.name === "NotReadableError" ? "The file was moved or changed. Choose it again." : "This disk image is damaged or built in an unusual way, so this page can’t read it."));
      return;
    }
    if (mine !== turn) return;
    dataView.textContent = "";
    parts = facts.apps.map(function(a, i){ return renderApp(a, !i); });
    image = renderImage(facts, !facts.apps.length);
    for (var i = 0; i < parts.length; i++){
      if (!parts[i]) continue;
      try { sig = await DMGCORE.sign(facts, facts.apps[i], percent(parts[i].badge)); }
      catch (e){ sig = { state: "unchecked", ticket: "unread", asks: Object.assign({}, facts.apps[i].asks, { box: undefined, partial: true }) }; }
      if (mine !== turn) return;
      renderSignature(parts[i], facts.apps[i], sig);
    }
    try { sig = await DMGCORE.image(facts, live); }
    catch (e){ sig = { state: "unchecked", ticket: "unread" }; }
    if (mine === turn) renderImageSignature(image, facts, sig);

    function percent(mark){
      var last = 0;
      return function(part){
        live();
        var now = Math.floor(part * 10) * 10;
        if (facts.size > 5e7 && now > last && now < 100){ last = now; setBadge(mark, "checking", now + "%"); }
      };
    }
  }
  function showExample(){
    turn++;
    syncLinkName("");
    startView("Example");
    var part = renderApp(EXAMPLE.facts.apps[0], true), image = renderImage(EXAMPLE.facts, false);
    renderSignature(part, EXAMPLE.facts.apps[0], Object.assign({ asks: EXAMPLE.facts.apps[0].asks }, EXAMPLE.app)); renderImageSignature(image, EXAMPLE.facts, EXAMPLE.image);
    dataView.prepend(el("p", "fx-example", "This is a made-up example. There is no such app."));
  }
  function readFile(file){
    if (!file) return;
    if (!isAccepted(file.name)){ if (!familyRoute(file)) toast("“" + short(file.name) + "” isn’t a DMG file"); return; }
    show(file);
  }
  function clearAll(){
    var viewing = body.classList.contains("viewing");
    turn++; currentName = "";
    syncLinkName("");
    dataView.hidden = true; dataView.textContent = "";
    empty.hidden = false; exampleRow.hidden = false;
    docTitle.textContent = BASE_TITLE; doc.title = BASE_TITLE;
    body.classList.remove("viewing", "hdr-hidden");
    clearTimeout(hdrIdleTimer);
    if (viewing) empty.focus({ preventScroll: true });
  }

  function openDialog(){ fileInput.click(); }

  fileInput.addEventListener("change", function(e){ var f = e.target.files && e.target.files[0]; if (f) readFile(f); fileInput.value = ""; });
  id("btnCopy").addEventListener("click", function(){
    if (dataView.hidden){ toast("Nothing to copy yet"); return; }
    var t = asText();
    if (navigator.clipboard && navigator.clipboard.writeText){ navigator.clipboard.writeText(t).then(function(){ toast("Details copied"); }, function(){ fallbackCopy(t); }); }
    else fallbackCopy(t);
  });
  function fallbackCopy(text){
    var ta = doc.createElement("textarea"); ta.value = text; ta.setAttribute("readonly","");
    ta.style.position = "fixed"; ta.style.opacity = "0"; doc.body.appendChild(ta); ta.select();
    try { doc.execCommand("copy"); toast("Details copied"); } catch (err){ toast("Copy not supported"); }
    doc.body.removeChild(ta);
  }
  id("btnClear").addEventListener("click", clearAll);
  id("btnExample").addEventListener("click", showExample);
  empty.addEventListener("click", openDialog);
  empty.addEventListener("keydown", function(e){ if (e.key === "Enter" || e.key === " "){ e.preventDefault(); openDialog(); } });

  // ---------- Header: auto-hides after 3s (collapses to a handle) while a file is open; ----------
  // ---------- hover, touch, scroll-up, or the Tab key brings it back. ------------
  var HDR_IDLE_MS = 3000, HDR_THRESH = 6, hdrIdleTimer = null;
  var lastPos = { win:0, data:0 };
  function showHeader(){ body.classList.remove("hdr-hidden"); }
  function hideHeader(){ if (body.classList.contains("viewing")) body.classList.add("hdr-hidden"); }
  function armIdleHide(){ clearTimeout(hdrIdleTimer); hdrIdleTimer = setTimeout(function(){ if (!topbar.contains(doc.activeElement) || !doc.activeElement.matches(":focus-visible")) hideHeader(); }, HDR_IDLE_MS); }
  function revealHeader(){ showHeader(); armIdleHide(); }
  function onScroll(k, pos){
    if (!body.classList.contains("viewing")) return;
    var d = pos - lastPos[k]; lastPos[k] = pos;
    if (d > HDR_THRESH){ hideHeader(); }
    else if (d < -HDR_THRESH){ revealHeader(); }
  }
  window.addEventListener("scroll", function(){ onScroll("win", window.pageYOffset || root.scrollTop || 0); }, { passive:true });
  dataView.addEventListener("scroll", function(){ onScroll("data", dataView.scrollTop); }, { passive:true });
  hoverZone.addEventListener("mouseenter", revealHeader);
  hoverZone.addEventListener("click", revealHeader);
  hoverZone.addEventListener("touchstart", function(){ revealHeader(); }, { passive:true });
  topbar.addEventListener("mouseenter", function(){ showHeader(); clearTimeout(hdrIdleTimer); });
  topbar.addEventListener("mouseleave", function(){ armIdleHide(); });
  // Keyboard: a focused button must not sit in a hidden header.
  topbar.addEventListener("focusin", function(){ showHeader(); clearTimeout(hdrIdleTimer); });
  topbar.addEventListener("focusout", function(){ if (body.classList.contains("viewing")) armIdleHide(); });
  function measureHeader(){ root.style.setProperty("--hdr-h", (topbar ? topbar.offsetHeight : 56) + "px"); }
  measureHeader(); window.addEventListener("resize", measureHeader);
  id("btnHideFooter").addEventListener("click", function(){ if (footerEl) footerEl.hidden = true; });

  // ---------- Hamburger flyout nav ----------
  var btnMenu = id("btnMenu"), navBackdrop = id("navBackdrop");
  function setNav(open){
    var was = body.classList.contains("nav-open");
    body.classList.toggle("nav-open", open); btnMenu.setAttribute("aria-expanded", open ? "true" : "false");
    id("main").inert = open; topbar.inert = open; footerEl.inert = open; doc.querySelector(".skip").inert = open; id("navPanel").inert = !open;       // Tab stays in the open menu, and out of a closed one
    if (open) id("navPanel").querySelector("a").focus(); else if (was) btnMenu.focus();
  }
  btnMenu.addEventListener("click", function(){ setNav(!body.classList.contains("nav-open")); });
  navBackdrop.addEventListener("click", function(){ setNav(false); });
  doc.addEventListener("keydown", function(e){
    if (!id("routeCard").hidden){                    // family-router card is modal (§6.10)
      if (e.key === "Escape"){ hideRouteCard(); return; }
      if (e.key === "Tab"){                          // Tab/Shift+Tab cycle the two buttons
        e.preventDefault();
        var go = id("routeGo"), no = id("routeDismiss");
        (doc.activeElement === go || go.disabled ? no : go).focus();
      }
      return;
    }
    if (e.key === "Escape") setNav(false);
  });

  // ---------- Background color (remembered) ----------
  function setCookie(name, val){ doc.cookie = name + "=" + encodeURIComponent(val) + "; max-age=31536000; path=/; SameSite=Lax"; }
  function getCookie(name){ var m = doc.cookie.match("(?:^|; )" + name.replace(/([.*+?^${}()|[\]\\])/g, "\\$1") + "=([^;]*)"); return m ? decodeURIComponent(m[1]) : null; }
  function hexToRgb(h){ h = h.replace("#",""); if (h.length===3) h = h.charAt(0)+h.charAt(0)+h.charAt(1)+h.charAt(1)+h.charAt(2)+h.charAt(2); var n = parseInt(h,16); return { r:(n>>16)&255, g:(n>>8)&255, b:n&255 }; }
  function srgb(c){ c/=255; return c<=0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055, 2.4); }
  function luminance(rgb){ return 0.2126*srgb(rgb.r) + 0.7152*srgb(rgb.g) + 0.0722*srgb(rgb.b); }
  function mix(a, b, t){ return "rgb(" + Math.round(a.r+(b.r-a.r)*t) + "," + Math.round(a.g+(b.g-a.g)*t) + "," + Math.round(a.b+(b.b-a.b)*t) + ")"; }
  function rgbStr(c){ return "rgb(" + c.r + "," + c.g + "," + c.b + ")"; }
  function applyColor(hex){
    if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) hex = "#ffffff";
    var bg = hexToRgb(hex);
    var lightText = luminance(bg) <= 0.179;
    var text = lightText ? { r:240, g:243, b:246 } : { r:31, g:35, b:40 };
    var accentHex = lightText ? "#8b93ff" : "#4f46e5";
    var ac = hexToRgb(accentHex), s = root.style;
    s.setProperty("--bg", hex); s.setProperty("--surface", hex);
    s.setProperty("--text", rgbStr(text));
    s.setProperty("--muted", mix(bg, text, 0.62)); s.setProperty("--border", mix(bg, text, 0.24));
    s.setProperty("--border-soft", mix(bg, text, 0.13));
    s.setProperty("--hover", mix(bg, text, 0.10)); s.setProperty("--accent", accentHex);
    s.setProperty("--accent-contrast", lightText ? "#0d1117" : "#ffffff");
    s.setProperty("--overlay", "rgba(" + ac.r + "," + ac.g + "," + ac.b + ",0.12)");
    s.setProperty("--shadow", lightText ? "rgba(0,0,0,0.6)" : "rgba(0,0,0,0.12)");
    s.setProperty("--header-bg", "rgba(" + bg.r + "," + bg.g + "," + bg.b + ",0.9)");
    s.colorScheme = lightText ? "dark" : "light";
    themeColor.setAttribute("content", hex);
  }
  function isHex6(v){ return /^#([0-9a-f]{6})$/i.test(v || ""); }
  function saveColor(val){ setCookie("mykk-bg", val); try { localStorage.setItem("mykk-bg", val); } catch (e) { /* private mode; the cookie above is the fallback */ } }
  function loadColor(){ var v = getCookie("mykk-bg"); if (!isHex6(v)) { try { v = localStorage.getItem("mykk-bg"); } catch (e) { v = null; } } return isHex6(v) ? v : ((window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches) ? "#0d1117" : "#ffffff"); }
  var saved = loadColor(); bgPicker.value = saved; applyColor(saved);
  bgPicker.addEventListener("input", function(){ applyColor(bgPicker.value); saveColor(bgPicker.value); syncThemeToggle(); });
  var themeToggle=document.getElementById("themeToggle"),themeIconSun=document.getElementById("themeIconSun"),themeIconMoon=document.getElementById("themeIconMoon");
  function isDarkBg(){ try { return luminance(hexToRgb(bgPicker.value)) <= 0.179; } catch(e){ return false; } }
  function syncThemeToggle(){ if(!themeToggle) return; var dark=isDarkBg(); themeToggle.setAttribute("aria-pressed", dark?"true":"false"); themeToggle.setAttribute("aria-label", dark?"Switch to light theme":"Switch to dark theme"); if(themeIconSun){ if(dark) themeIconSun.setAttribute("hidden",""); else themeIconSun.removeAttribute("hidden"); } if(themeIconMoon){ if(dark) themeIconMoon.removeAttribute("hidden"); else themeIconMoon.setAttribute("hidden",""); } }
  if(themeToggle){ themeToggle.addEventListener("click", function(){ var next=isDarkBg()?"#ffffff":"#0d1117"; bgPicker.value=next; applyColor(next); saveColor(next); syncThemeToggle(); }); }
  syncThemeToggle();

  // ---------- Family router (§6.10): offer card, sender, and hand-off receiver ----------
  var routeFile = null, routeKey = "", routePrevFocus = null, handoff = null;
  function cancelHandoff(){                    // tear down a pending hand-off (sender below)
    if (!handoff) return;
    window.removeEventListener("message", handoff.onMsg);
    clearTimeout(handoff.timer);
    handoff = null;
  }
  function showRouteCard(file, key){
    cancelHandoff();                           // a new offer aborts any pending hand-off
    if (id("routeCard").hidden) routePrevFocus = doc.activeElement;  // don't capture our own button
    routeFile = file; routeKey = key;
    var t = FAMILY[key];
    // FSI…PDI bidi-isolate the untrusted name so U+202E-style overrides
    // can't visually reorder the sentence.
    id("routeMsg").textContent = "“\u2068" + short(file.name) + "\u2069” looks like " + t.kind + " — it belongs to " + t.label + ".";
    id("routeGo").textContent = "Open " + t.domain + " ↗";
    id("routeSub").textContent = "Your file stays on this device — nothing is uploaded.";
    id("routeGo").disabled = false;
    id("routeBackdrop").hidden = false; id("routeCard").hidden = false;
    id("routeGo").focus();
  }
  function hideRouteCard(){
    cancelHandoff();                           // dismissal aborts a pending hand-off
    id("routeBackdrop").hidden = true; id("routeCard").hidden = true;
    routeFile = null; routeKey = "";
    if (routePrevFocus && routePrevFocus.focus) routePrevFocus.focus();
  }
  function familyRoute(file){
    var n = String(file && file.name || "").toLowerCase();
    var key = FAMILY_NAMES[n];
    if (!key){
      var i = n.lastIndexOf(".");
      var ext = i >= 0 ? n.slice(i + 1) : "";
      key = FAMILY_MAP[ext];
    }
    if (!key || FAMILY[key].domain === DOMAIN) return false;  // unknown type, or our own → caller keeps its toast
    showRouteCard(file, key);
    return true;
  }
  id("routeGo").addEventListener("click", function(){
    if (!routeFile || id("routeGo").disabled) return;               // no double-fire
    cancelHandoff();
    var t = FAMILY[routeKey], origin = "https://" + t.domain, file = routeFile;
    var w = window.open(origin + "/#fvh=" + encodeURIComponent(short(file.name)));
    if (!w){ id("routeSub").textContent = "Couldn’t open the tab — allow pop-ups for this site and try again."; return; }
    id("routeGo").disabled = true;
    var h = {};
    h.onMsg = function(e){
      if (e.source !== w || e.origin !== origin || !e.data) return;
      if (e.data.type === "fv-ready") w.postMessage({ type:"fv-file", file:file }, origin);
      else if (e.data.type === "fv-ack"){ hideRouteCard(); toast("Sent to " + t.label); }  // hideRouteCard tears the handshake down
    };
    h.timer = setTimeout(function(){
      if (handoff !== h) return;
      cancelHandoff();
      id("routeSub").textContent = "Tab opened — drop the file there.";   // Level-1 fallback
    }, 10000);
    handoff = h;
    window.addEventListener("message", h.onMsg);
  });
  id("routeDismiss").addEventListener("click", hideRouteCard);
  id("routeBackdrop").addEventListener("click", hideRouteCard);

  // Receiver — a sibling family tab hands a File across via postMessage (§6.10).
  window.addEventListener("message", function(e){
    if (FAMILY_ORIGINS.indexOf(e.origin) === -1) return;      // family origins only
    var d = e.data;
    if (d && d.type === "fv-file" && d.file instanceof File){ // clone re-creates a real File in this realm
      readFile(d.file);
      e.source.postMessage({ type:"fv-ack" }, e.origin);      // ack = received and handed to the loader
    }
  });
  function fromLink(key){                                      // ⚠️ stranger-controlled — textContent only
    var m = new RegExp("[#&]" + key + "=([^&]*)").exec(location.hash);
    try { return m && short(decodeURIComponent(m[1])); } catch (_) { return ""; }  // a malformed %-escape must not abort the receiver
  }
  var fvhName = fromLink("fvh");
  if (fvhName != null){
    history.replaceState(null, "", location.pathname + location.search);  // always clear, opener or not
    if (window.opener){
      try { window.opener.postMessage({ type:"fv-ready" }, "*"); } catch(_){ /* opener may be cross-origin */ }
      window.opener = null;    // sever the reverse-navigation channel once the ping is out
      var fvhSub = doc.querySelector(".empty-sub");           // "Receiving …" while the hand-off is pending
      if (fvhSub && fvhName){
        var fvhSubPrev = fvhSub.textContent;
        fvhSub.textContent = "Receiving a file…";                // not its name, which is a stranger's words
        setTimeout(function(){ fvhSub.textContent = fvhSubPrev; }, 10000);
      }
    }
  }

  // A bookmarked or shared link can carry the name of the file last viewed
  // (#name=, set by syncLinkName above). The empty page says only that there
  // was a file: the name is whatever a stranger typed, so it is never shown.
  // Skipped when an #fvh hand-off is already customizing the same element.
  if (fvhName == null && !currentName){
    if (fromLink("name")){
      var lastSub = doc.querySelector(".empty-sub");
      if (lastSub){
        lastSub.textContent = "This link was shared for a file. The file isn’t in the link, so open your own copy.";
      }
    }
  }

  // ---------- Drag & drop / paste ----------
  var dragDepth = 0;
  function showOverlay(s){ overlay.classList.toggle("show", s); }
  window.addEventListener("dragenter", function(e){
    if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") === -1) return;
    e.preventDefault(); dragDepth++; showOverlay(true);
  });
  window.addEventListener("dragover", function(e){ e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = "copy"; });
  window.addEventListener("dragleave", function(e){ e.preventDefault(); dragDepth--; if (dragDepth <= 0){ dragDepth = 0; showOverlay(false); } });
  window.addEventListener("drop", function(e){
    e.preventDefault(); dragDepth = 0; showOverlay(false);
    var dt = e.dataTransfer; if (!dt) return;
    if (dt.files && dt.files.length) readFile(dt.files[0]);
  });
  window.addEventListener("paste", function(e){
    var cd = e.clipboardData || window.clipboardData; if (!cd) return;
    if (cd.files && cd.files.length){ e.preventDefault(); readFile(cd.files[0]); }
  });

  // Footer year. Set here because the CSP blocks inline scripts.
  doc.getElementById("footer-year").textContent = new Date().getFullYear();
})();
