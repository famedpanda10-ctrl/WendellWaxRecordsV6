"""Validate the crawlable storefront heads and the offline catalog renderer."""
import json
import re
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tools.build_seo import ROOT, CONFIG, build  # noqa: E402


class Page(HTMLParser):
    def __init__(self, source):
        super().__init__(convert_charrefs=True)
        self.meta = {}
        self.canonical = []
        self.tags = []
        self.title = ""
        self.json_ld = []
        self.capture = ""
        self.raw = ""
        self.feed(source)

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        self.tags.append((tag, attrs))
        if tag == "meta":
            key = attrs.get("name") or attrs.get("property")
            self.meta.setdefault(key, []).append(attrs.get("content", ""))
        if tag == "link" and attrs.get("rel") == "canonical":
            self.canonical.append(attrs["href"])
        if tag == "title" or tag == "script" and attrs.get("type") == "application/ld+json":
            self.capture = tag
            self.raw = ""

    def handle_data(self, data):
        if self.capture:
            self.raw += data

    def handle_endtag(self, tag):
        if tag == self.capture:
            if tag == "title":
                self.title = self.raw
            else:
                self.json_ld.append(json.loads(self.raw))
            self.capture = ""


class SeoTests(unittest.TestCase):
    def test_public_and_private_routes(self):
        config = json.loads(CONFIG.read_text(encoding="utf-8"))
        base = config["base_url"]
        urls = set()
        titles = set()
        descriptions = set()
        for path in ROOT.glob("*.html"):
            source = path.read_text(encoding="utf-8")
            if re.fullmatch(r"google[0-9a-f]{16}\.html", path.name):
                self.assertEqual(source.strip(), f"google-site-verification: {path.name}")
                continue
            page = Page(source)
            directives = ", ".join(page.meta.get("robots", []))
            if path.name not in config["pages"]:
                self.assertIn("noindex", directives, path.name)
                continue
            self.assertNotIn("noindex", directives, path.name)
            url = urljoin(base, "" if path.name == "index.html" else path.name)
            urls.add(url)
            self.assertEqual(page.canonical, [url], path.name)
            title = page.title.strip()
            description, = page.meta["description"]
            self.assertTrue(title and description)
            self.assertNotIn(title, titles)
            self.assertNotIn(description, descriptions)
            titles.add(title)
            descriptions.add(description)
            self.assertEqual(page.meta["og:title"], [title])
            self.assertEqual(page.meta["og:url"], [url])
            self.assertEqual(page.meta["twitter:title"], [title])
            self.assertEqual(page.meta["twitter:image"], page.meta["og:image"])
            self.assertEqual(page.meta["twitter:description"], page.meta["og:description"])
            self.assertEqual(page.meta["twitter:card"], ["summary_large_image"])
            self.assertTrue(page.meta["og:image:alt"][0].strip())
            self.assertTrue(all(int(page.meta[f"og:image:{dimension}"][0]) > 0 for dimension in ("width", "height")))
            image, = page.meta["og:image"]
            self.assertEqual(urlsplit(image).scheme, "https")
            if image.startswith(base):
                self.assertTrue((ROOT / image.removeprefix(base)).is_file(), image)
            headings = [int(tag[1]) for tag, _ in page.tags if len(tag) == 2 and tag[0] == "h" and tag[1] in "123456"]
            self.assertEqual(headings[0], 1, path.name)
            self.assertEqual(headings.count(1), 1, path.name)
            self.assertTrue(all(current <= previous + 1 for previous, current in zip(headings, headings[1:])), path.name)
            self.assertTrue(all("alt" in attrs for tag, attrs in page.tags if tag == "img"), path.name)
            self.assertTrue(any(tag == "link" and attrs.get("rel") == "icon" and
                                (ROOT / attrs["href"]).is_file() for tag, attrs in page.tags), path.name)
            graph, = page.json_ld
            self.assertEqual(graph["@context"], "https://schema.org")
            if path.name == "index.html":
                self.assertEqual({node["@type"] for node in graph["@graph"]}, {"Store", "WebSite"})
            else:
                crumbs = next(node for node in graph["@graph"] if node["@type"] == "BreadcrumbList")
                self.assertEqual(crumbs["itemListElement"][-1]["item"], url)
                if path.name == "after-party.html":
                    event = next(node for node in graph["@graph"] if node["@type"] == "Event")
                    self.assertEqual(event["location"]["address"]["addressLocality"], "Wendell")
                    self.assertRegex(event["startDate"], r"T\d\d:\d\d:\d\d-\d\d:\d\d$")
        locs = [node.text for node in ElementTree.parse(ROOT / "sitemap.xml").findall(".//{*}loc")]
        self.assertCountEqual(locs, urls)
        self.assertNotIn("Disallow:", (ROOT / "robots.txt").read_text(encoding="utf-8"))
        self.assertIn("Sitemap: " + base + "sitemap.xml", (ROOT / "robots.txt").read_text(encoding="utf-8"))

    def test_static_catalog_and_unsafe_inputs(self):
        record = {
            "id": "68eee146-c579-4c29-92c0-48509f7d1ed9", "title": "Isolated fixture", "artist": "Fixture artist",
            "description": 'Test </script><script>alert("fixture")</script>', "format": "Vinyl",
            "condition": "Used", "price": "12.34", "availability": "online", "published": True,
            "image": "https://example.test/cover.jpg", "image_alt": "Fixture record artwork",
            "image_width": 1200, "image_height": 1200,
        }
        path = f"records/{record['id']}.html"
        result = build(catalog=[record])
        self.assertIn(path, result["sitemap.xml"])
        self.assertIn(path, result["inventory.html"])
        self.assertNotIn('<script>alert("fixture")', result[path])
        page = Page(result[path])
        self.assertIn("Fixture artist", page.title)
        self.assertNotIn("robots", page.meta)
        product = page.json_ld[0]["@graph"][0]
        self.assertEqual(product["description"], record["description"])
        self.assertEqual(product["offers"]["price"], "12.34")
        self.assertEqual(product["offers"]["availability"], "https://schema.org/InStock")
        self.assertIn("../product.html?id=" + record["id"], result[path])
        store_only = Page(build(catalog=[dict(record, availability="in_store")])[path])
        self.assertNotIn("offers", store_only.json_ld[0]["@graph"][0])
        self.assertNotIn(path, build(catalog=[dict(record, availability="unavailable")]))
        self.assertNotIn(path, build(catalog=[dict(record, published=False)]))
        for change in ({"price": "NaN"}, {"image": "javascript:test"}, {"image_width": 0}, {"id": "../admin"}):
            with self.assertRaises(ValueError):
                build(catalog=[dict(record, **change)])
        with self.assertRaises(ValueError):
            build(catalog=[record, record])
        with tempfile.TemporaryDirectory() as folder:
            directory = Path(folder)
            snapshot = directory / "fixture.json"
            snapshot.write_text(json.dumps([record]), encoding="utf-8")
            output = directory / "preview"
            command = [sys.executable, str(ROOT / "tools/build_seo.py"), "--catalog", str(snapshot),
                       "--output", str(output)]
            subprocess.run(command, check=True)
            self.assertTrue((output / path).is_file())
            self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)

    def test_owner_override_and_verification(self):
        result = build({"visit.html": {"description": "Owner-approved test only."}}, verification="isolated_test_fixture")
        self.assertEqual(Page(result["visit.html"]).meta["description"], ["Owner-approved test only."])
        self.assertEqual(Page(result["index.html"]).meta["google-site-verification"], ["isolated_test_fixture"])
        with self.assertRaises(ValueError):
            build({"admin.html": {}})
        with self.assertRaises(ValueError):
            build({"index.html": {"image": "https://example.test/no-metadata.jpg"}})


if __name__ == "__main__":
    unittest.main()
