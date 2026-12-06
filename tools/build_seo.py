"""Render crawlable metadata and an optional reviewed inventory snapshot."""
import argparse
from datetime import datetime
from decimal import Decimal
from html import escape
import json
from pathlib import Path
import re
from urllib.parse import urljoin, urlsplit
from uuid import UUID
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
STORE = "Wendell Wax Records"
SCHEMA = "https://schema.org"
SOCIAL = "assets/store-social.jpg"
START = "<!-- SEO: generated -->"
END = "<!-- /SEO: generated -->"
CONFIG = ROOT / "site-seo.json"


def required(value, maximum):
    if not isinstance(value, str) or not 0 < len(value.strip()) <= maximum or any(ord(c) < 32 for c in value.strip()):
        raise ValueError(f"Expected plain text between 1 and {maximum} characters")
    return value.strip()


def https_url(value):
    value = required(value, 1800)
    parts = urlsplit(value)
    if (parts.scheme != "https" or not parts.hostname or parts.username or parts.password
            or any(c.isspace() for c in value) or "\\" in value):
        raise ValueError("Expected an HTTPS URL")
    return value


def base_url(value):
    url = https_url(value)
    parts = urlsplit(url)
    if parts.query or parts.fragment or not url.endswith("/"):
        raise ValueError("The site base must end with / and have no query or fragment")
    return url


def meta(name, value, attribute="name"):
    return f'<meta {attribute}="{name}" content="{escape(str(value), quote=True)}">'


def ld(value):
    data = json.dumps(value, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    return f'<script type="application/ld+json">{data}</script>'


def metadata(base, path, title, description, *, image=SOCIAL, alt=STORE + " logo beside the shop name",
             size=(1200, 630), sharing=None, graph=None, verification=None, kind="website"):
    url = urljoin(base, path)
    image = urljoin(base, image)
    sharing = sharing or description
    values = [
        f"<title>{escape(title)}</title>",
        meta("description", description),
        f'<link rel="canonical" href="{escape(url)}">',
    ]
    for key, value in {
        "type": kind, "site_name": STORE, "title": title, "description": sharing, "url": url,
        "image": image, "image:alt": alt,
    }.items():
        values.append(meta("og:" + key, value, "property"))
    if size:
        values += [meta("og:image:width", size[0], "property"), meta("og:image:height", size[1], "property")]
    for key, value in {
        "card": "summary_large_image", "title": title, "description": sharing, "image": image, "image:alt": alt,
    }.items():
        values.append(meta("twitter:" + key, value))
    if verification and not path:
        if not re.fullmatch(r"[A-Za-z0-9_-]{15,150}", verification):
            raise ValueError("Invalid Google verification token")
        values.append(meta("google-site-verification", verification))
    if graph:
        values.append(ld({"@context": SCHEMA, "@graph": graph}))
    return "\n".join([START, *values, END])


def address():
    return {"@type": "PostalAddress", "streetAddress": "3 N Main Street", "addressLocality": "Wendell",
            "addressRegion": "NC", "postalCode": "27591", "addressCountry": "US"}


def breadcrumbs(base, path, label, parent=None):
    items = [("Home", base)]
    if parent:
        items.append(parent)
    items.append((label, urljoin(base, path)))
    return {"@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i, "name": name, "item": url}
        for i, (name, url) in enumerate(items, 1)
    ]}


def graph_for(base, path, title, homepage_description, event):
    if not path:
        return [
            {"@type": "Store", "@id": base + "#store", "name": STORE, "url": base,
             "logo": urljoin(base, "assets/wwr-logo.webp"), "address": address(),
             "telephone": "+1-984-256-2880", "description": homepage_description,
             "sameAs": ["https://www.instagram.com/wendell.wax.records/", "https://youtube.com/@wendell.wax.records"]},
            {"@type": "WebSite", "@id": base + "#website", "url": base, "name": STORE,
             "publisher": {"@id": base + "#store"}},
        ]
    result = [breadcrumbs(base, path, title.split(" | ")[0])]
    if event:
        start = datetime.fromisoformat(required(event.get("start"), 35))
        if start.utcoffset() is None or "T" not in event["start"]:
            raise ValueError("Events require a local date, time and UTC offset")
        image = required(event.get("image"), 240)
        if not image.startswith("assets/") or ".." in Path(image).parts or not (ROOT / image).is_file():
            raise ValueError("Use an existing local event image")
        result.append({
            "@type": "Event", "name": required(event.get("name"), 150),
            "startDate": event["start"], "url": urljoin(base, path),
            "image": urljoin(base, image),
            "description": required(event.get("description"), 300),
            "eventAttendanceMode": SCHEMA + "/OfflineEventAttendanceMode",
            "location": {"@type": "Place", "name": STORE, "address": address()},
            "organizer": {"@id": base + "#store"},
        })
    return result


def replace_block(source, block):
    pattern = re.escape(START) + r".*?" + re.escape(END)
    if re.search(pattern, source, re.S):
        return re.sub(pattern, lambda _: block, source, count=1, flags=re.S)
    obsolete = (r'<title>.*?</title>|<link\s+rel="canonical"[^>]*>|'
                r'<meta\s+(?:property="og:[^"]+"|name="(?:description|twitter:[^"]+)")[^>]*>|'
                r'<script type="application/ld\+json">.*?</script>')
    head, close, rest = source.partition("</head>")
    head = re.sub(obsolete, "", head, flags=re.S)
    head = re.sub(r"\n(?:[ \t]*\n){2,}", "\n", head)
    return head.rstrip() + "\n" + block + "\n" + close + rest


def product_page(base, record):
    if not isinstance(record, dict):
        raise ValueError("Expected a product object")
    if record.get("availability") not in {"online", "in_store"} or record.get("published") is not True:
        return None
    identifier = str(UUID(required(record.get("id"), 36)))
    name = required(record.get("title"), 150)
    artist = required(record.get("artist"), 150)
    description = required(record.get("description"), 500)
    summary = description if len(description) <= 160 else description[:157].rstrip() + "…"
    format_name = required(record.get("format"), 80)
    condition = required(record.get("condition"), 80)
    art = https_url(record.get("image"))
    alt = required(record.get("image_alt"), 240)
    width, height = record.get("image_width"), record.get("image_height")
    if any(type(dimension) is not int or not 1 <= dimension <= 12000 for dimension in (width, height)):
        raise ValueError("Provide the actual product image dimensions")
    path = f"records/{identifier}.html"
    live_path = "../product.html?id=" + identifier
    details = {"@type": "Product", "name": f"{artist} — {name}", "description": description,
               "image": art, "sku": identifier, "url": urljoin(base, path),
               "additionalProperty": [{"@type": "PropertyValue", "name": key, "value": value}
                                      for key, value in [("Format", format_name), ("Condition", condition)]]}
    price_label = ""
    if record.get("price") is not None:
        amount = required(record["price"], 9)
        if not re.fullmatch(r"\d{1,6}(?:\.\d{1,2})?", amount, flags=re.ASCII):
            raise ValueError("Invalid product price")
        price = Decimal(amount)
        price_label = f"<p>Listed price ${price:.2f} USD</p>"
        if record["availability"] == "online":
            details["offers"] = {"@type": "Offer", "priceCurrency": "USD", "price": f"{price:.2f}",
                                 "availability": SCHEMA + "/InStock", "url": urljoin(base, path)}
    head = metadata(base, path, f"{artist} — {name} | {STORE}", summary, image=art, alt=alt,
                    size=(width, height), kind="product", graph=[
                        details, breadcrumbs(base, path, name, ("Inventory", urljoin(base, "inventory.html")))
                    ])
    stock = "Listed online" if record["availability"] == "online" else "Listed in-store only"
    return path, f"{artist} — {name}", f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
{head}
<link rel="icon" href="../favicon.webp" type="image/webp"><link rel="stylesheet" href="../styles.css">
</head><body><main class="section-pad utility-page">
<nav aria-label="Breadcrumb"><a class="text-link" href="../index.html">{STORE}</a> · <a class="text-link" href="../inventory.html">Inventory</a></nav>
<h1>{escape(name)}</h1><p>{escape(artist)} · {escape(format_name)} · {escape(condition)}</p>
<img src="{escape(art)}" alt="{escape(alt)}" width="{width}" height="{height}" style="display:block;width:min(100%,28rem);height:auto">
<p>{escape(description)}</p>{price_label}<p>{stock}. Check the current listing for up-to-date availability and pricing.</p>
<a class="button button-teal" href="{live_path}">Check current listing</a>
</main></body></html>
"""


def build(overrides=None, catalog=None, verification=None, check=False):
    config = json.loads(CONFIG.read_text(encoding="utf-8"))
    base = base_url(config["base_url"])
    verification = verification or config.get("google_verification")
    overrides = {} if overrides is None else overrides
    if not isinstance(overrides, dict) or set(overrides) - config["pages"].keys():
        raise ValueError("An SEO override references an unknown public page")
    events = config.get("events", {})
    if not isinstance(events, dict) or not events.keys() <= (config["pages"].keys() - {"index.html"}):
        raise ValueError("Events must have a registered public page")
    outputs = {}
    urls = []
    titles, descriptions = set(), set()
    for page, (default_title, default_description) in config["pages"].items():
        path = "" if page == "index.html" else page
        override = overrides.get(page, {})
        if not isinstance(override, dict) or set(override) - {"title", "description", "sharing", "image", "alt", "width", "height"}:
            raise ValueError("An SEO override contains an unknown field")
        title = required(override.get("title", default_title), 120)
        description = required(override.get("description", default_description), 200)
        if title in titles or description in descriptions:
            raise ValueError("Public titles and descriptions must be unique")
        titles.add(title)
        descriptions.add(description)
        image = override.get("image", SOCIAL)
        if image != SOCIAL:
            https_url(image)
        alt = required(override.get("alt", STORE + " logo beside the shop name"), 240)
        size = (1200, 630) if image == SOCIAL else (override.get("width"), override.get("height"))
        if image != SOCIAL and ("width" not in override or "height" not in override or "alt" not in override):
            raise ValueError("Custom sharing images need dimensions and alternative text")
        if any(type(n) is not int or not 1 <= n <= 12000 for n in size):
            raise ValueError("Invalid sharing image dimensions")
        sharing = required(override.get("sharing", description), 200)
        graph = graph_for(base, path, title, default_description, events.get(page))
        block = metadata(base, path, title, description, image=image, alt=alt, size=size,
                         sharing=sharing, graph=graph, verification=verification)
        outputs[page] = replace_block((ROOT / page).read_text(encoding="utf-8"), block)
        urls.append(urljoin(base, path))

    if catalog is not None and not isinstance(catalog, list):
        raise ValueError("The catalog must be a JSON array")
    products = {}
    product_labels = {}
    for record in catalog or []:
        result = product_page(base, record)
        if result:
            path, label, source = result
            if path in products:
                raise ValueError("Duplicate inventory ID")
            products[path] = source
            product_labels[path] = label
    if products:
        separator = '\n<!-- Catalog links -->\n'
        inventory = outputs["inventory.html"]
        links = ["<section aria-label=\"Published record listings\"><h2>Published record listings</h2><ul>"]
        for path, label in sorted(product_labels.items()):
            label = escape(label)
            links.append(f'<li><a class="text-link" href="{path}">{label}</a></li>')
        links.append("</ul></section>")
        inventory = inventory.replace("</main>", separator + "\n".join(links) + separator + "</main>", 1)
        outputs["inventory.html"] = inventory
        outputs.update(products)
        urls.extend(urljoin(base, path) for path in sorted(products))
    sitemap = ET.Element("urlset", xmlns="http://www.sitemaps.org/schemas/sitemap/0.9")
    for url in urls:
        ET.SubElement(ET.SubElement(sitemap, "url"), "loc").text = url
    ET.indent(sitemap, space="  ")
    outputs["sitemap.xml"] = '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(sitemap, encoding="unicode") + "\n"
    outputs["robots.txt"] = f"User-agent: *\nAllow: /\n\nSitemap: {urljoin(base, 'sitemap.xml')}\n"
    return outputs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--overrides", type=Path, help="Owner-approved SEO JSON export")
    parser.add_argument("--catalog", type=Path, help="Reviewed public inventory JSON snapshot")
    parser.add_argument("--output", type=Path, help="Clean copy of the site for an optional catalog build")
    parser.add_argument("--google-verification", help="Genuine Search Console token")
    parser.add_argument("--check", action="store_true", help="Check committed SEO output without writing")
    args = parser.parse_args()
    if args.catalog and (not args.output or args.output.resolve() == ROOT):
        parser.error("--catalog requires a separate clean --output site copy")
    if args.catalog and ((args.output / "records").exists() or
                         (args.output / "inventory.html").exists() and
                         "<!-- Catalog links -->" in (args.output / "inventory.html").read_text(encoding="utf-8")):
        parser.error("Use a clean site copy so expired catalog entries cannot survive.")
    overrides_file = args.overrides or ROOT / "seo-overrides.json"
    overrides = json.loads(overrides_file.read_text(encoding="utf-8")) if overrides_file.exists() or args.overrides else None
    catalog = json.loads(args.catalog.read_text(encoding="utf-8")) if args.catalog else None
    outputs = build(overrides, catalog, args.google_verification)
    for filename, output in outputs.items():
        destination = (args.output or ROOT) / filename
        if args.check:
            if not destination.exists() or destination.read_text(encoding="utf-8") != output:
                raise SystemExit(f"Regenerate {filename} using tools/build_seo.py")
        else:
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_text(output, encoding="utf-8")


if __name__ == "__main__":
    main()
