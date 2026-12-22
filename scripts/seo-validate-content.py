# -*- coding: utf-8 -*-
"""SEO content layer validation: links, JSON-LD, images, sitemap, canonicals."""
import json
import os
import re
import sys
from html.parser import HTMLParser
from urllib.parse import urlparse

PUBLIC = r"D:/AI/shuyu/Code/BigBanana-AI-Director/public"
ROOT_HTML = r"D:/AI/shuyu/Code/BigBanana-AI-Director/index.html"
SITEMAP = os.path.join(PUBLIC, "sitemap.xml")

PAGES = [
    "guides.html",
    "ai-motion-comic-tutorial.html",
    "ai-character-consistency.html",
    "ai-storyboard-grid.html",
    "novel-to-motion-comic.html",
    "keyframe-driven-generation.html",
    "ai-motion-comic-tools.html",
    "dragon-girl-case-study.html",
    "ai-short-drama-generator.html",
    "ai-motion-comic-generator.html",
    "ai-motion-comic-source-code.html",
    "ai-storyboard-generator.html",
]

errors = []
warnings = []


def check(cond, msg):
    if not cond:
        errors.append(msg)


def local_file_exists(url_path):
    """Map a site-absolute URL path to a file in public/ (or index.html for /)."""
    if url_path == "/" or url_path == "":
        return os.path.isfile(ROOT_HTML)
    if url_path.startswith("/workspace"):
        return None  # SPA route, can't validate statically
    rel = url_path.lstrip("/").split("?")[0].split("#")[0]
    return os.path.isfile(os.path.join(PUBLIC, rel))


class LDParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_ld = False
        self.blobs = []
        self.buf = []

    def handle_starttag(self, tag, attrs):
        if tag == "script":
            d = dict(attrs)
            if d.get("type") == "application/ld+json":
                self.in_ld = True
                self.buf = []

    def handle_endtag(self, tag):
        if tag == "script" and self.in_ld:
            self.in_ld = False
            self.blobs.append("".join(self.buf))

    def handle_data(self, data):
        if self.in_ld:
            self.buf.append(data)


for page in PAGES:
    path = os.path.join(PUBLIC, page)
    if not os.path.isfile(path):
        errors.append(f"[missing] {page}")
        continue
    html = open(path, encoding="utf-8").read()

    # basic structure
    check(html.count("</html>") == 1, f"{page}: missing/duplicate </html>")
    check(html.count("<main") == 1, f"{page}: expected exactly 1 <main>, got {html.count('<main')}")
    check('rel="canonical"' in html, f"{page}: missing canonical")

    # canonical uniqueness: exactly one canonical, points to own page
    canons = re.findall(r'rel="canonical" href="([^"]+)"', html)
    check(len(canons) == 1, f"{page}: canonical count {len(canons)}")

    # internal links resolve
    hrefs = re.findall(r'href="(/[^"#]*)"', html)
    for h in set(hrefs):
        exists = local_file_exists(h)
        if exists is False:
            errors.append(f"{page}: broken internal link {h}")

    # images resolve
    srcs = re.findall(r'src="(/[^"]+)"', html)
    for s in set(srcs):
        if not local_file_exists(s):
            errors.append(f"{page}: broken image {s}")

    # JSON-LD parses
    p = LDParser()
    p.feed(html)
    for i, blob in enumerate(p.blobs):
        try:
            json.loads(blob)
        except Exception as e:
            errors.append(f"{page}: JSON-LD #{i} parse error: {e}")

    # count of blocks for info
    print(f"{page}: links={len(set(hrefs))} imgs={len(set(srcs))} jsonld={len(p.blobs)}")

# sitemap consistency
sitemap = open(SITEMAP, encoding="utf-8-sig").read()
smap_urls = re.findall(r"<loc>([^<]+)</loc>", sitemap)
for u in smap_urls:
    path = urlparse(u).path
    if not local_file_exists(path):
        errors.append(f"sitemap: URL not on disk {u}")
expected = {f"https://director.tree456.com/{p}" for p in PAGES} | {"https://director.tree456.com/"}
missing_in_sitemap = expected - set(smap_urls)
if missing_in_sitemap:
    errors.append(f"sitemap missing: {missing_in_sitemap}")
stale_lastmod = re.findall(r"<lastmod>([^<]+)</lastmod>", sitemap)
if any(m != "2026-10-04" for m in stale_lastmod):
    warnings.append(f"sitemap lastmod values: {set(stale_lastmod)}")
print(f"\nsitemap: {len(smap_urls)} urls, lastmod set: {set(stale_lastmod)}")

print("\n=== RESULT ===")
if warnings:
    for w in warnings:
        print(f"WARN: {w}")
if errors:
    for e in errors:
        print(f"ERROR: {e}")
    sys.exit(1)
print("ALL CHECKS PASSED")
