"""Check that local links and asset references resolve under GitHub Pages."""
import re
from html.parser import HTMLParser
from pathlib import Path
from xml.etree import ElementTree
from urllib.parse import unquote, urljoin, urlsplit

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://example.test/WendellWaxRecordsV6/"


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.references = []
        self.ids = set()
        self.feed(path.read_text(encoding="utf-8"))

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        for name in ("href", "src", "data-full-art"):
            if attrs.get(name):
                self.references.append(attrs[name])
        for candidate in (attrs.get("srcset") or "").split(","):
            parts = candidate.split()
            if parts:
                self.references.append(parts[0])
        if attrs.get("id"):
            self.ids.add(attrs["id"])


pages = {path: Page(path) for path in sorted(ROOT.glob("*.html"))}
failures = []
if not pages:
    raise SystemExit("No storefront pages found.")
references = {path: page.references for path, page in pages.items()}
for stylesheet in ROOT.glob("*.css"):
    references[stylesheet] = re.findall(r"""url\(\s*['"]?([^'"\s)]+)""", stylesheet.read_text(encoding="utf-8"))
sitemap = ROOT / "sitemap.xml"
sitemap_urls = ElementTree.parse(sitemap).getroot().findall(".//{*}loc")
references[sitemap] = [
    urlsplit(entry.text or "").path.removeprefix(urlsplit(BASE).path) or "./"
    for entry in sitemap_urls
]
for path, entry_urls in references.items():
    for reference in entry_urls:
        original = urlsplit(reference)
        if original.scheme or original.netloc:
            continue
        url = urlsplit(urljoin(BASE + path.name, reference))
        prefix = urlsplit(BASE).path
        if not url.path.startswith(prefix):
            failures.append(f"{path.name}: leaves the GitHub Pages project path: {reference}")
            continue
        target = ROOT / unquote(url.path.removeprefix(prefix))
        if target.is_dir():
            target /= "index.html"
        if not target.is_file():
            failures.append(f"{path.name}: missing {reference}")
        elif url.fragment and target in pages and unquote(url.fragment) not in pages[target].ids:
            failures.append(f"{path.name}: missing anchor {reference}")

if failures:
    raise SystemExit("\n".join(failures))
print(f"Checked links, anchors and assets in {len(pages)} HTML pages.")
