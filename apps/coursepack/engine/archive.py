#!/usr/bin/env python3
"""Personal offline archives. Course discovery and all credentials stay on this device."""
import argparse
import http.client
import ipaddress
import socket
import copy
import html
import http.cookiejar
import json
import mimetypes
import os
import re
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse as U
import urllib.request as R
import zipfile
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from pathlib import Path

LMS = "https://courses.edx.org"
HOSTS = {"courses.edx.org", "learning.edx.org", "www.edx.org", "edx.org"}
DOCS = {".pdf", ".ppt", ".pptx", ".docx", ".epub", ".xlsx", ".csv", ".zip", ".ipynb", ".odt", ".odp"}
SUBS = {".srt", ".txt", ".vtt"}
VIDEOS = {".mp4", ".m4v", ".webm", ".mov"}
SAFE_EXT = DOCS | SUBS | VIDEOS | {".mp3", ".m4a", ".ogg", ".mkv"}
LIMIT = 12 * 1024**3
# Course sites handled by yt-dlp's own extractors: name, cookie domain, hosts, course path, canonical URL.
SITES = {
    "coursera": ("Coursera", "coursera.org", {"www.coursera.org", "coursera.org"}, r"/learn/([a-z0-9][a-z0-9-]{0,120})(?:/.*)?", "https://www.coursera.org/learn/{}", "https://www.coursera.org/learn/COURSE"),
    "udemy": ("Udemy", "udemy.com", {"www.udemy.com", "udemy.com"}, r"/course/([a-z0-9][a-z0-9_-]{0,160})(?:/.*)?", "https://www.udemy.com/course/{}/", "https://www.udemy.com/course/COURSE/"),
}

def url(value):
    if not isinstance(value, str) or not value or any(c.isspace() or ord(c) < 32 for c in value):
        raise ValueError("Pass the URL alone, without a prompt, yt-dlp command, or quotes.")
    p = U.urlsplit(value)
    if p.scheme != "https" or not p.hostname or p.username or p.password or p.port not in (None,443):
        raise ValueError("Expected an HTTPS URL without credentials or a custom port.")
    if any(c in value for c in (chr(92),chr(34),chr(39))): raise ValueError("Paste the URL without quotes.")
    return value

def course_id(value):
    p = U.urlsplit(url(value))
    if p.hostname not in HOSTS:
        return None
    m = re.fullmatch(r"/(?:course|courses)/(course-v1:[\w.%~+-]+)(?:/home)?/?", U.unquote(p.path))
    if not m:
        raise ValueError("For edX use the learner course home URL ending in /course/course-v1:ORG+CODE+RUN/home.")
    return m[1]

def provider(value):
    """(site key, course slug, canonical course URL) for a Coursera or Udemy course, else None."""
    p = U.urlsplit(url(value))
    for key, (name, _, hosts, pattern, canonical, example) in SITES.items():
        if p.hostname in hosts:
            m = re.fullmatch(pattern, U.unquote(p.path))
            if not m: raise ValueError(f"For {name} use the course URL {example}.")
            return key, m[1], canonical.format(m[1])
    return None

def site_cookies(browser, cookiefile, base):
    """Cookies for one site only, from a local Netscape jar or a local browser profile."""
    if cookiefile:
        source = http.cookiejar.MozillaCookieJar(cookiefile)
        source.load(ignore_discard=True)
    else:
        try:
            from yt_dlp.cookies import extract_cookies_from_browser
        except ImportError:
            raise ValueError("Install yt-dlp into the Python environment used by CoursePack.")
        name, _, profile = browser.partition(":")
        source = extract_cookies_from_browser(name, os.path.expanduser(profile) if profile else None)
    for c in source:
        d = c.domain.lstrip(".")
        if d == base or d.endswith("." + base):
            yield copy.copy(c)

def scope_url(value):
    if U.urlsplit(url(value)).hostname not in HOSTS:
        raise ValueError("Unexpected LMS origin.")
    return value

def slug(s):
    return re.sub(r"[^\w. -]", "_", str(s), flags=re.ASCII).strip(" .")[:86] or "Untitled"

class Redirect(R.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        url(newurl)
        nxt = super().redirect_request(req, fp, code, msg, headers, newurl)
        if nxt:
            nxt.remove_header("Cookie")
            nxt.remove_header("Authorization")
        return nxt

class PublicHTTPS(http.client.HTTPSConnection):
    def connect(self):
        # Connect to a checked address while keeping the original name for SNI and TLS verification.
        answers = socket.getaddrinfo(self.host, self.port, type=socket.SOCK_STREAM)
        if not answers or any(not ipaddress.ip_address(entry[4][0]).is_global for entry in answers):
            raise ValueError("Course downloads must resolve to a public server.")
        last = None
        for family, typ, proto, _, addr in answers:
            sock = socket.socket(family,typ,proto)
            try:
                sock.settimeout(self.timeout)
                sock.connect(addr)
                self.sock = self._context.wrap_socket(sock, server_hostname=self.host)
                return
            except OSError as e:
                last = e
                sock.close()
        raise OSError("Could not connect to download host") from last

class PublicHandler(R.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(PublicHTTPS,req,context=self._context)

class Session:
    def __init__(self, browser=None, cookiefile=None):
        jar = http.cookiejar.CookieJar()
        if cookiefile or browser:
            # Never send the rest of the browser's sessions to any course asset host.
            for c in site_cookies(browser, cookiefile, "edx.org"):
                jar.set_cookie(c)
        self.client = R.build_opener(R.ProxyHandler({}),PublicHandler(),R.HTTPCookieProcessor(jar), Redirect())
    def open(self, value):
        return self.client.open(R.Request(url(value), headers={"User-Agent":"CoursePack/0.3 (personal offline download)", "Accept-Encoding":"identity"}), timeout=40)
    def body(self, value, maximum=16*1024**2):
        with self.open(scope_url(value)) as f:
            scope_url(f.geturl())
            b = f.read(maximum + 1)
            if len(b)>maximum: raise ValueError("Page exceeded discovery limit.")
            return b
    def data(self, value):
        try: return json.loads(self.body(value))
        except (UnicodeError,json.JSONDecodeError):
            raise ValueError("edX did not return course data. Sign in, check enrollment, and pass your local browser profile or cookies file.") from None

class Anchors(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.items, self.current = [], None
    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.finish()
            self.current = (dict(attrs), [])
    def handle_data(self, data):
        if self.current: self.current[1].append(data)
    def handle_endtag(self, tag):
        if tag == "a": self.finish()
    def finish(self):
        if self.current: self.items.append(self.current)
        self.current = None

def assets(markup, base):
    parser = Anchors()
    parser.feed(markup)
    parser.finish()
    for a, chunks in parser.items:
        href = a.get("href") or ""
        if not href or href.startswith("#"): continue
        link = U.urljoin(base, href)
        try: url(link)
        except ValueError: continue
        p = U.urlsplit(link)
        ext = Path(U.unquote(p.path)).suffix.lower()
        name = " ".join(" ".join(chunks).split()) or a.get("aria-label") or a.get("title") or ""
        label = (name+" "+(a.get("class") or "")).lower()
        if ext in DOCS: kind = "handout"
        elif ext in SUBS or (("transcript" in label or "subtitle" in label or "subrip" in label or "(.txt)" in label or "(.srt)" in label or "(.vtt)" in label) and ("download" in label or "download" in a)): kind = "transcript"
        elif ("download" in a or "download" in label) and (ext in VIDEOS or "video" in label): kind = "video"
        elif "download" in a and Path(a.get("download") or "").suffix.lower() in DOCS: kind = "handout"
        else: continue
        if kind == "transcript" and ext not in SUBS:
            ext = next((e for e in (".srt",".txt",".vtt") if e in label),"")
        yield {"url":link, "name":name or Path(p.path).name or kind, "kind":kind, "ext":ext if ext in SAFE_EXT else ""}

def walk(tree):
    blocks = tree.get("blocks", {})
    if not isinstance(blocks,dict) or tree.get("root") not in blocks:
        raise ValueError("The course outline is missing or inaccessible.")
    stack, seen = [(tree["root"], [])], set()
    while stack:
        key, path = stack.pop()
        if key in seen or key not in blocks: continue
        seen.add(key)
        b = blocks[key]
        title = b.get("display_name") or b.get("type","Unit")
        if b.get("type") in ("chapter","sequential","vertical"):
            path = path + [title]
        yield b, " / ".join(path + ([title] if not path or path[-1]!=title else []))
        stack.extend((k,path) for k in reversed(b.get("children", [])))

def say(message):
    """Progress for the person watching. stdout stays reserved for the final JSON result."""
    print(message, file=sys.stderr, flush=True)

ENCODINGS = ("desktop_mp4", "desktop_webm", "mobile_high", "mobile_low", "fallback")
YOUTUBE = {"www.youtube.com", "youtube.com", "youtu.be", "m.youtube.com"}

def published(b):
    """Video and transcript the course publishes for offline use in the blocks API, as the edX apps read them.
    Returns (items, reason): items is None when the API carried no video data for this block."""
    d = b.get("student_view_data")
    if not isinstance(d, dict): return None, ""
    if d.get("only_on_web"): return [], "Video plays on the web only"
    name, found = b.get("display_name") or "Video", []
    enc = d.get("encoded_videos") if isinstance(d.get("encoded_videos"), dict) else {}
    def link(key):
        v = enc.get(key)
        try: return url(v.get("url")) if isinstance(v, dict) and v.get("url") else None
        except ValueError: return None
    for key in ENCODINGS:
        u = link(key)
        ext = Path(U.unquote(U.urlsplit(u).path)).suffix.lower() if u else ""
        if u and ext in VIDEOS:
            found.append({"url": u, "name": name, "kind": "video", "ext": ext}); break
    else:
        u = link("youtube")
        if u and U.urlsplit(u).hostname in YOUTUBE:
            found.append({"url": u, "name": name, "kind": "video", "ext": ".mp4", "via": "youtube"})
    tr = d.get("transcripts") if isinstance(d.get("transcripts"), dict) else {}
    lang = "en" if "en" in tr else next((k for k in sorted(tr) if k.lower().startswith("en")), next(iter(sorted(tr)), None))
    if lang:
        try: found.append({"url": scope_url(tr[lang]), "name": name + " transcript (" + slug(lang) + ")", "kind": "transcript", "ext": ".srt"})
        except (ValueError, TypeError): pass
    return found, "No downloadable encoding published for this video"

def discover(session, cid, username=None):
    if not username:
        me = session.data(LMS + "/api/user/v1/me")
        username = me.get("username") if isinstance(me,dict) else None
    if not username: raise ValueError("Could not identify learner. Pass --username with your edX username and local sign-in.")
    q = U.urlencode(dict(course_id=cid, username=username, depth="all", requested_fields="children,student_view_data", student_view_data="video", return_type="dict"))
    say("Reading the course outline from edX...")
    tree = session.data(LMS + "/api/courses/v1/blocks/?" + q)
    out, skipped, seen = [], [], set()
    def add(markup, origin, section):
        found = list(assets(markup,origin))
        for a in found:
            if a["url"] not in seen:
                seen.add(a["url"]); out.append(dict(a,section=section))
        return bool(found)
    # Course home handouts are separate from unit HTML on many Open edX installations.
    try:
        handouts = session.data(LMS+"/api/course_home/v1/outline/"+U.quote(cid,safe=":+"))
        value = handouts.get("course_handouts") or handouts.get("handouts_html")
        if isinstance(value,str): add(value,LMS+"/courses/"+cid+"/info", "Course handouts")
        else:
            raw = session.body(LMS+"/courses/"+U.quote(cid,safe=":+")+"/info").decode(errors="replace")
            add(raw,LMS+"/courses/"+cid+"/info","Course handouts")
    except (ValueError,OSError,AttributeError): skipped.append({"section":"Course handouts","reason":"Handout page unavailable"})
    units = list(walk(tree))
    api = lambda b: b.get("type") == "video" and isinstance(b.get("student_view_data"), dict)
    pages = [b for b,_ in units if b.get("type") in ("video","html") and not api(b)]
    say(f"Outline: {len(units)} units, {sum(b.get('type')=='video' for b,_ in units)} videos. Reading {len(pages)} unit pages for download links...")
    def load(b):
        try:
            origin = scope_url(U.urljoin(LMS,b["student_view_url"]))
            return origin, session.body(origin).decode(errors="replace")
        except (ValueError,TypeError,KeyError,OSError): return None
    loaded = {}
    # Unit pages are independent. Reading a few at a time turns minutes of silence into seconds.
    with ThreadPoolExecutor(max_workers=6) as pool:
        for n,(b,page) in enumerate(zip(pages, pool.map(load, pages)), 1):
            loaded[id(b)] = page
            if n % 25 == 0 or n == len(pages): say(f"  read {n}/{len(pages)} unit pages")
    for b,section in units:
        if b.get("type") not in ("video","html"):
            if b.get("type") not in ("course","chapter","sequential","vertical"):
                skipped.append({"section":section,"reason":"Interactive or unsupported unit"})
            continue
        if api(b):
            found, why = published(b)
            for a in found:
                if a["url"] not in seen:
                    seen.add(a["url"]); out.append(dict(a,section=section))
            if not found: skipped.append({"section":section,"reason":why})
            continue
        page = loaded.get(id(b))
        if page is None: skipped.append({"section":section,"reason":"Learner view unavailable"})
        elif not add(page[1],page[0],section): skipped.append({"section":section,"reason":"No supported download link in learner view"})
    say(f"Found {len(out)} files to download: " + ", ".join(f"{sum(a['kind']==k for a in out)} {k}s" for k in ("video","transcript","handout")) + ".")
    return out,skipped

def youtube(value, tmp, max_bytes):
    """One public YouTube lecture the course embeds, through yt-dlp. No course cookies are passed."""
    if U.urlsplit(url(value)).hostname not in YOUTUBE: raise ValueError("Download failed or access denied")
    dest = Path(tmp)/"yt"; dest.mkdir(exist_ok=True)
    for old in dest.iterdir(): old.unlink()
    try: result = subprocess.run([sys.executable,"-m","yt_dlp","--ignore-config","--no-playlist","--match-filter","!is_live","--max-filesize",str(max(1,max_bytes)),"--no-progress","-f","bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b","--merge-output-format","mp4","--restrict-filenames","-o",str(dest)+"/%(id).50B.%(ext)s","--",value],timeout=7200,stdout=sys.stderr)
    except subprocess.SubprocessError: raise ValueError("Download failed or access denied") from None
    files = [f for f in dest.iterdir() if f.is_file() and f.suffix.lower() in VIDEOS]
    if result.returncode != 0 or len(files) != 1: raise ValueError("Download failed or access denied")
    return files[0]

def archive(items, skipped, session, out, title, max_bytes=LIMIT):
    report = {"title":title,"files":[],"skipped":list(skipped)}
    with zipfile.ZipFile(out, "w", allowZip64=True) as z, tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        used = 0
        for i,a in enumerate(items,1):
            part = Path(tmp)/"asset"
            say(f"[{i}/{len(items)}] {a['kind']}: {str(a['name'])[:70]}")
            try:
                if a.get("via") == "youtube":
                    got = youtube(a["url"], tmp, max_bytes-used)
                    ext = got.suffix.lower(); got.replace(part)
                    if used+part.stat().st_size>max_bytes: raise ValueError("Archive size budget exceeded")
                else:
                  with session.open(a["url"]) as f, part.open("wb") as w:
                    ctype = f.headers.get_content_type()
                    if ctype in ("text/html","application/xhtml+xml","application/json","application/dash+xml","application/vnd.apple.mpegurl","application/x-mpegurl"):
                        raise ValueError("Download returned a web page or login response")
                    ext = a.get("ext") or Path(f.headers.get_filename() or "").suffix.lower() or mimetypes.guess_extension(ctype) or ""
                    if ext not in SAFE_EXT: ext = {"video":".mp4","transcript":".txt"}.get(a["kind"],".bin")
                    declared = f.headers.get("Content-Length")
                    if declared and int(declared)>max_bytes-used: raise ValueError("Archive size budget exceeded")
                    size, mark = int(declared) if declared else 0, 0
                    while buf:=f.read(1024*512):
                        if used+w.tell()+len(buf)>max_bytes: raise ValueError("Archive size budget exceeded")
                        w.write(buf)
                        if size>20*1024**2 and w.tell()*4//size>mark:
                            mark = w.tell()*4//size; say(f"      {mark*25}% of {size/1024**2:.0f} MB")
                    if w.tell()==0 or (declared and w.tell()!=int(declared)): raise ValueError("Incomplete download")
                stem = slug(a["name"])
                if stem.lower().endswith(ext): stem = stem[:-len(ext)]
                file = f"materials/{i:04d}-{slug(stem)}{ext}"
                z.write(part,file)
                used += part.stat().st_size
                report["files"].append(dict(section=a["section"],kind=a["kind"],file=file,bytes=part.stat().st_size))
            except (OSError, ValueError, http.client.HTTPException) as e:
                # Avoid leaking signed URLs, provider headers, or local cookie paths in the archive.
                reason = str(e) if isinstance(e,ValueError) and str(e) in {"Incomplete download","Archive size budget exceeded","Download returned a web page or login response"} else "Download failed or access denied"
                report["skipped"].append(dict(section=a["section"],reason=reason))
                say("      skipped: "+reason)
            finally: part.unlink(missing_ok=True)
        say(f"Writing the index. {len(report['files'])} files saved, {len(report['skipped'])} items skipped, {used/1024**2:.0f} MB.")
        finish(z,report)
    return report

def finish(z,report):
    links = "".join(f'<li><a href="{U.quote(f["file"])}">{html.escape(f["section"])}</a> ({html.escape(f["kind"])})</li>' for f in report["files"])
    missed = "".join(f'<li>{html.escape(f["section"])} — {html.escape(f["reason"])}</li>' for f in report["skipped"])
    z.writestr("index.html",'<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><title>CoursePack archive</title><style>body{font:18px/1.6 system-ui;max-width:58rem;margin:4vw auto;padding:1rem}li{margin:.5rem 0}</style><h1>'+html.escape(report["title"])+"</h1><h2>Files</h2><ol>"+links+"</ol><h2>Skipped</h2><ul>"+missed+"</ul>")
    z.writestr("manifest.json",json.dumps(report,indent=2,ensure_ascii=False))

def video(value,out,max_bytes=LIMIT):
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        # Invoke through this interpreter so cookie extraction and the CLI use the same installation.
        result=subprocess.run([sys.executable,"-m","yt_dlp","--ignore-config","--no-playlist","--match-filter","!is_live","--max-downloads","1","--max-filesize",str(max_bytes),"--no-progress","--no-simulate","--write-subs","--sub-langs","en.*","--restrict-filenames","-o",tmp+"/%(title).80B-%(id).50B.%(ext)s","--",url(value)],timeout=7200,stdout=sys.stderr)
        files=[f for f in sorted(Path(tmp).iterdir()) if f.is_file() and f.suffix.lower() not in (".part",".ytdl",".temp")]
        if result.returncode not in (0,101) or not any(f.suffix.lower() not in SUBS for f in files):
            raise ValueError("yt-dlp did not finish downloading a video. Check its message above.")
        if sum(f.stat().st_size for f in files)>max_bytes: raise ValueError("Downloaded media exceed the archive limit.")
        report={"title":"Video archive","files":[],"skipped":[]}
        with zipfile.ZipFile(out,"w",allowZip64=True) as z:
            for f in files:
                filename="materials/"+f.name
                z.write(f,filename)
                report["files"].append(dict(section=f.stem,file=filename,kind="transcript" if f.suffix in SUBS else "video",bytes=f.stat().st_size))
            finish(z,report)
        return report

BUDGET = "Archive size budget exceeded"

def reason(message):
    """A fixed, safe reason for a yt-dlp error: never a signed URL, header or cookie path."""
    m = message.lower()
    if "drm" in m: return "DRM-protected lecture, not downloaded"
    if any(w in m for w in ("premium", "purchase", "enroll", "subscri", "locked", "not available", "no video formats", "log in", "login", "sign in", "unauthorized", "forbidden", "403", "401")):
        return "Not available to this account"
    if "unsupported" in m or "no video" in m: return "No downloadable video in this item"
    return "Download failed or access denied"

class Log:
    def __init__(self): self.skipped = []
    def note(self, m):
        # yt-dlp skips a file over --max-filesize without raising an error.
        if "larger than max-filesize" in m: self.skipped.append({"section": "Course item", "reason": BUDGET})
    def debug(self, m):
        self.note(m)
        if not m.startswith("[debug]"): print(m, file=sys.stderr)
    def info(self, m): self.note(m); print(m, file=sys.stderr)
    def warning(self, m): self.note(m); print("WARNING: " + m, file=sys.stderr)
    def error(self, m):
        print(m, file=sys.stderr)
        tag = re.search(r"\[[\w:+-]{1,40}\] ([\w.-]{1,80}):", m)
        self.skipped.append({"section": "Lecture " + tag[1] if tag else "Course item", "reason": reason(m)})

def course(key, page, out, browser=None, cookiefile=None, max_bytes=LIMIT, label=None):
    """A signed-in Coursera or Udemy course through yt-dlp: lectures in order, English subtitles, loss report."""
    name, base = SITES[key][:2]
    try:
        import yt_dlp
    except ImportError:
        raise ValueError("Install yt-dlp into the Python environment used by CoursePack.")
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        jarfile = Path(tmp)/"cookies.txt"
        jar = http.cookiejar.MozillaCookieJar(str(jarfile))
        # Only this site's cookies reach yt-dlp. The jar lives in a private temporary directory.
        for c in site_cookies(browser, cookiefile, base): jar.set_cookie(c)
        if not len(jar):
            raise ValueError(f"No {name} sign-in found. Sign in to {name} in that browser profile, or pass a {name} cookies file.")
        fd = os.open(jarfile, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600); os.close(fd)
        jar.save(ignore_discard=True, ignore_expires=True)
        media = Path(tmp)/"media"; media.mkdir()
        log, meta, state = Log(), {}, {"done": 0, "over": False}
        def hook(d):
            info = d.get("info_dict") or {}
            if d.get("status") == "finished":
                state["done"] += d.get("total_bytes") or d.get("downloaded_bytes") or 0
            elif d.get("status") == "downloading" and state["done"] + (d.get("downloaded_bytes") or 0) > max_bytes:
                state["over"] = True
                raise yt_dlp.utils.DownloadCancelled(BUDGET)
            if info and "ydl" in state:
                stem = Path(state["ydl"].prepare_filename(info)).stem
                part = " / ".join(str(x) for x in (info.get("chapter"), info.get("title")) if x)
                meta[stem] = part or stem
        opts = {
            "cookiefile": str(jarfile), "ignoreerrors": True, "noplaylist": False, "restrictfilenames": True,
            "outtmpl": str(media/"%(playlist_index|0)04d-%(title).80B-%(id).40B.%(ext)s"),
            "writesubtitles": True, "subtitleslangs": ["en.*"], "noprogress": True, "logger": log,
            "progress_hooks": [hook], "max_filesize": max_bytes, "retries": 3, "fragment_retries": 3,
            "match_filter": yt_dlp.utils.match_filter_func("!is_live"), "sleep_interval_requests": 0.5,
        }
        with yt_dlp.YoutubeDL(opts) as ydl:
            state["ydl"] = ydl
            try: ydl.download([page])
            except yt_dlp.utils.DownloadCancelled: pass
            finally: state.pop("ydl", None)
        files = [f for f in sorted(media.iterdir()) if f.is_file() and f.suffix.lower() not in (".part", ".ytdl", ".temp")]
        report = {"title": f"{name} course {label or page}", "files": [], "skipped": list(log.skipped)}
        if state["over"]: report["skipped"].append({"section": "Remaining lectures", "reason": BUDGET})
        used = 0
        with zipfile.ZipFile(out, "w", allowZip64=True) as z:
            for f in files:
                if f.suffix.lower() not in SAFE_EXT: continue
                if used + f.stat().st_size > max_bytes:
                    report["skipped"].append({"section": f.stem, "reason": BUDGET}); continue
                section = next((v for k, v in meta.items() if f.name.startswith(k + ".")), f.stem)
                filename = "materials/" + f.name
                z.write(f, filename); used += f.stat().st_size
                report["files"].append(dict(section=section, file=filename, kind="transcript" if f.suffix.lower() in SUBS else "video", bytes=f.stat().st_size))
            finish(z, report)
        return report

def supplied_links(path):
    items,seen=[],set()
    for i,line in enumerate(Path(path).read_text().splitlines(),1):
        if not line.strip() or line.startswith("#"): continue
        parts=line.split("\t")
        if len(parts)!=3 or parts[0] not in ("video","transcript","handout") or not parts[1].strip():
            raise ValueError(f"Links file line {i}: use kind<TAB>title<TAB>HTTPS download URL.")
        kind,name,link=parts;link=url(link.strip())
        if link in seen: continue
        seen.add(link);ext=Path(U.urlsplit(link).path).suffix.lower()
        items.append(dict(url=link,name=name,section=name,kind=kind,ext=ext if ext in SAFE_EXT else ""))
    return items

SIGNED_IN = {"edX": ("edx.org", {"edxloggedin", "edx-jwt-cookie-header-payload"}), "Coursera": ("coursera.org", {"CAUTH"}), "Udemy": ("udemy.com", {"access_token", "ud_user_jwt", "dj_session_id"})}

def signin(browser=None, cookiefile=None):
    """Which course sites this browser profile or jar holds a sign-in for. Names only, never values."""
    return {site: any(c.name in names for c in site_cookies(browser, cookiefile, base)) for site, (base, names) in SIGNED_IN.items()}

def main():
    if sys.argv[1:2] == ["--signin"]:
        q=argparse.ArgumentParser(); q.add_argument("--signin",action="store_true")
        who=q.add_mutually_exclusive_group(required=True); who.add_argument("--browser"); who.add_argument("--cookies")
        b=q.parse_args(); print(json.dumps(signin(b.browser,b.cookies))); return
    p=argparse.ArgumentParser()
    p.add_argument("url"); p.add_argument("-o","--output",required=True,type=Path); p.add_argument("--username")
    p.add_argument("--links-file",help="Use a local TSV of edX download links instead of automatic discovery.")
    p.add_argument("--max-gib",type=int,choices=range(1,1025),metavar="1..1024",default=12)
    auth=p.add_mutually_exclusive_group(); auth.add_argument("--browser"); auth.add_argument("--cookies")
    a=p.parse_args(); cid=course_id(a.url); site=None if cid else provider(a.url); dest=a.output.expanduser().resolve()
    if dest.exists(): raise ValueError("Output already exists. Choose another ZIP name.")
    dest.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        pack=Path(tmp)/"archive.zip"
        if cid:
            session=Session(a.browser,a.cookies)
            items,skip=(supplied_links(a.links_file),[]) if a.links_file else discover(session,cid,a.username)
            report=archive(items,skip,session,pack,cid,a.max_gib*1024**3)
        elif site:
            if a.links_file: raise ValueError("A links file is for edX courses only.")
            if not (a.browser or a.cookies): raise ValueError(SITES[site[0]][0]+" needs your sign-in. Pass --browser with your local profile, or --cookies with a local cookie jar.")
            report=course(site[0],site[2],pack,a.browser,a.cookies,a.max_gib*1024**3,site[1])
        else:
            if a.browser or a.cookies or a.links_file: raise ValueError("Browser sign-in is supported for edX, Coursera and Udemy courses only.")
            report=video(a.url,pack,a.max_gib*1024**3)
        if not report["files"]:
            for item in report["skipped"][:15]: print(item["section"]+" — "+item["reason"],file=sys.stderr)
            raise ValueError("No downloadable materials found. No ZIP was created. Check your sign-in and enrollment, and whether the lectures are DRM-protected or download-disabled.")
        os.link(pack,dest)  # same FS, atomic and never overwrites
        print(json.dumps({"archive":str(dest),"files":len(report["files"]),"skipped":len(report["skipped"])}))
if __name__=="__main__":
    try: main()
    except urllib.error.HTTPError as e: sys.exit(f"edX returned HTTP {e.code}. Check your signed-in profile, course enrollment, and username.")
    except (ValueError,OSError,subprocess.SubprocessError) as e: sys.exit(str(e))
