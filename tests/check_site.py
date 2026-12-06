"""Check that local links and asset references resolve under GitHub Pages."""
from html.parser import HTMLParser
from pathlib import Path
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
        for name in ("href", "src"):
            if attrs.get(name):
                self.references.append(attrs[name])
        if attrs.get("id"):
            self.ids.add(attrs["id"])


pages = {path: Page(path) for path in sorted(ROOT.glob("*.html"))}
failures = []
if not pages:
    raise SystemExit("No storefront pages found.")
for path, page in pages.items():
    for reference in page.references:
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
