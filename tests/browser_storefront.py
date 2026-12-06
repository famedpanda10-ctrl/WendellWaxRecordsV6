"""Browser checks using a static server and local fixtures only."""
import io
import json
import os
from pathlib import Path
import threading
from tempfile import TemporaryDirectory
import wave
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
WIDTHS = (320, 375, 390, 768, 1024, 1280, 1440, 1920)
AXE = Path(os.environ["WWR_AXE_PATH"]).resolve()
PRODUCT_ID = "1e4bf2ba-46a7-4315-b9ca-a48666e5e8ba"
SECOND_ID = "2e4bf2ba-46a7-4315-b9ca-a48666e5e8ba"


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def copyfile(self, source, outputfile):
        try:
            super().copyfile(source, outputfile)
        except (BrokenPipeError, ConnectionResetError):
            # Chromium sometimes cancels lazy image requests on navigation.
            pass


def audio_fixture():
    output = io.BytesIO()
    with wave.open(output, "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(8000)
        audio.writeframes(bytes(8000 * 2 * 5))
    return {"name": "test-tone.wav", "mimeType": "audio/wav", "buffer": output.getvalue()}


def routes_and_accessibility(page, base):
    failures = []
    for path in sorted(ROOT.glob("*.html")):
        response = page.goto(f"{base}/{path.name}", wait_until="domcontentloaded")
        assert response and response.ok, path
        for width in WIDTHS:
            page.set_viewport_size({"width": width, "height": 880})
            page.evaluate("async () => { await document.fonts.ready; await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); }")
            assert page.evaluate("document.documentElement.scrollWidth === innerWidth"), (path.name, width)
        for width in (390, 1440):
            page.set_viewport_size({"width": width, "height": 880})
            page.add_script_tag(path=AXE)
            violations = page.evaluate("""async () => {
                const results = await axe.run({runOnly: {
                    type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']
                }});
                return results.violations.map(v => [v.id, v.nodes.map(n => n.target)]);
            }""")
            if violations:
                failures.append((path.name, width, violations))
    assert not failures, json.dumps(failures)
    print("All 15 routes passed overflow at eight widths and axe checks at phone and desktop widths.")


def navigation_and_gallery(page, base):
    page.set_viewport_size({"width": 320, "height": 600})
    page.goto(base)
    menu = page.get_by_role("button", name="Open menu")
    expect(menu).to_be_visible()
    assert 'menu-toggle' in menu.get_attribute("class")
    page.keyboard.press("Tab")
    expect(page.get_by_role("link", name="Skip to content")).to_be_focused()
    page.keyboard.press("Enter")
    expect(page.get_by_role("main")).to_be_focused()
    menu.focus()
    page.keyboard.press("Enter")
    expect(page.locator(".menu-toggle")).to_have_attribute("aria-expanded", "true")
    assert page.locator("#main-nav > a:not(.account-nav-link, .wishlist-nav-link)").count() == 9
    page.keyboard.press("Escape")
    expect(menu).to_be_focused()
    menu.click()
    page.locator(".topline span").first.click()
    expect(menu).to_have_attribute("aria-expanded", "false")
    menu.click()
    page.set_viewport_size({"width": 1920, "height": 900})
    expect(page.locator(".menu-toggle")).to_be_hidden()
    expect(page.locator(".menu-toggle")).to_have_attribute("aria-expanded", "false")
    page.set_viewport_size({"width": 960, "height": 600})
    expect(page.get_by_role("button", name="Open menu")).to_be_visible()
    page.goto(base + "/parody-covers.html")
    cover = page.get_by_role("button", name="Enlarge", exact=False).first
    cover.click()
    dialog = page.get_by_role("dialog", name="Artwork viewer")
    expect(dialog).to_be_visible()
    expect(dialog.get_by_role("button", name="Close")).to_be_focused()
    page.keyboard.press("ArrowRight")
    expect(dialog.locator("figcaption")).to_contain_text("2 of")
    page.keyboard.press("Escape")
    expect(dialog).to_be_hidden()
    expect(cover).to_be_focused()
    print("Vinyl menu, keyboard focus, desktop reset and gallery dialog passed.")


def account_navigation(page, base):
    page.set_viewport_size({"width": 1920, "height": 900})
    page.goto(base)
    icon = page.locator("#main-nav > .account-nav-link")
    expect(icon).to_have_attribute("href", "account.html")
    expect(page.locator('#main-nav > .wishlist-nav-link + .account-nav-link')).to_be_visible()

    fixture = """
      window.supabaseClient = {
        auth: {onAuthStateChange(fn) { window.changeAccount = fn; fn('INITIAL_SESSION', null); }},
        async rpc(name) {
          if (name !== 'is_store_manager') throw Error('Unexpected RPC');
          await new Promise(resolve => setTimeout(resolve, 25));
          if (window.ownerResult === 'error') throw Error('RPC unavailable');
          return {data: window.ownerResult === true};
        }
      };
    """
    page.route("**/supabase-config.js", lambda route: route.fulfill(content_type="text/javascript", body=fixture))
    page.reload()
    page.wait_for_function("typeof changeAccount === 'function'")
    for result in [False, True, "error"]:
        page.evaluate("result => { window.ownerResult=result; changeAccount('SIGNED_IN', {user:{id:'fixture-user'}}); }", result)
        expected = "admin.html" if result is True else "account.html"
        expect(icon).to_have_attribute("href", expected)
        expect(icon).to_have_attribute("aria-label", "Store Manager" if result is True else "Record account")
    page.evaluate("""async () => {
      window.ownerResult = true;
      changeAccount('SIGNED_IN', {user:{id:'fixture-owner'}});
      await new Promise(resolve => setTimeout(resolve, 5));
      changeAccount('SIGNED_OUT', null);
      await new Promise(resolve => setTimeout(resolve, 40));
    }""")
    expect(icon).to_have_attribute("href", "account.html")
    page.unroute("**/supabase-config.js")
    print("Account icon routes visitors and customers to Account, and verified owners to Store Manager.")


def commerce_and_audio(page, base):
    page.route("**/supabase-config.js", lambda route: route.fulfill(
        content_type="text/javascript",
        body=f"""window.supabaseClient = {{
          from: () => {{
            const id = new URLSearchParams(location.search).get('id') || '{PRODUCT_ID}';
            const row = {{id,title:id==='{PRODUCT_ID}'?'Fixture record':'Second fixture record',
              artist:'Fixture artist',price:10,quantity:2,reserved_quantity:0,
              format:'Vinyl',condition:'Used',is_available_online:true,image_url:'assets/wwr-logo-small.webp',additional_image_urls:['assets/people/ziggy-small.webp']}};
            const q={{then(resolve){{return Promise.resolve({{data:[row],count:1}}).then(resolve);}}}};
            for(const method of ['select','or','gte','eq','order','range'])q[method]=()=>q;
            q.maybeSingle=async()=>({{data:row}});
            q.in=async()=>({{data:[row]}});
            return q;
          }}
        }};""",
    ))
    page.set_viewport_size({"width": 390, "height": 844})
    page.goto(base + "/inventory.html")
    page.get_by_role("button", name="Wishlist for Fixture record").click()
    expect(page).to_have_url(base + f"/account.html?return=wishlist&save={PRODUCT_ID}")
    expect(page.locator("#account-status")).to_contain_text("Record accounts are being set up")
    page.goto(base + f"/product.html?id={PRODUCT_ID}")
    photo = page.get_by_role("button", name="Photo 2")
    photo.click()
    expect(photo).to_have_attribute("aria-pressed", "true")
    expect(page.locator('meta[name="robots"]')).to_have_attribute("content", "noindex, follow")
    expect(page.locator("#product-image")).to_have_attribute("src", base + "/assets/people/ziggy-small.webp")
    zoom = page.get_by_role("button", name="Enlarge cover art")
    zoom.click()
    expect(page.get_by_role("dialog", name="Artwork viewer")).to_be_visible()
    page.keyboard.press("Escape")
    expect(zoom).to_be_focused()
    add = page.get_by_role("button", name="Add to cart", exact=True)
    add.click()
    drawer = page.get_by_role("dialog", name="Your Cart")
    expect(drawer).to_be_visible()
    expect(drawer.get_by_role("button", name="Close cart")).to_be_focused()
    page.keyboard.press("Shift+Tab")
    expect(drawer.get_by_role("link", name="View cart & checkout")).to_be_focused()
    page.keyboard.press("Escape")
    expect(add).to_be_focused()
    page.goto(base + f"/product.html?id={SECOND_ID}")
    expect(page.locator("#recent-records-list")).to_contain_text("Fixture record")
    page.goto(base + "/cart.html")
    expect(page.locator("#cart-page-subtotal")).to_have_text("$10.00")
    expect(page.get_by_role("button", name="Continue to checkout")).to_be_disabled()
    page.goto(base)
    with TemporaryDirectory() as folder:
        fixture = Path(folder) / "test-tone.wav"
        fixture.write_bytes(audio_fixture()["buffer"])
        page.locator("#local-audio-file").set_input_files(fixture)
        expect(page.locator("#local-audio-status")).to_contain_text("is ready")
        assert page.locator("#local-audio").evaluate("audio => audio.paused")
        page.locator("#local-audio").evaluate("audio => { audio.currentTime = 2; }")
        page.wait_for_function("JSON.parse(localStorage.getItem('wendell-local-audio-position'))?.second === 2")
        page.reload()
        page.locator("#local-audio-file").set_input_files(fixture)
        expect(page.locator("#local-audio-status")).to_contain_text("is ready")
        assert page.locator("#local-audio").evaluate("audio => audio.paused && audio.currentTime === 2")
    print("Disconnected wishlist save, product zoom, cart focus, checkout hold and local audio position passed.")
    page.unroute("**/supabase-config.js")


def authenticated_wishlist(page, base):
    stub = """
      const user = {id:'11111111-1111-4111-8111-111111111111',email:'fixture@example.test',user_metadata:{}};
      const load = () => JSON.parse(sessionStorage.getItem('test-wishlist') || '[]');
      const store = rows => sessionStorage.setItem('test-wishlist', JSON.stringify(rows));
      let authCallback;
      function makeRow(values) {
        return {id:crypto.randomUUID(),album_name:null,song_title:null,artist:null,
          ...values,products:[],match_count:0};
      }
      window.supabaseClient = {
        auth:{
          onAuthStateChange(fn){authCallback=fn;fn('INITIAL_SESSION',sessionStorage.fixtureSignedIn?{user}:null);},
          async signInWithPassword(){sessionStorage.fixtureSignedIn='1';authCallback('SIGNED_IN',{user});return {};},
          async signUp(){return {data:{session:null}};}
        },
        async rpc(name) {
          if(name==='is_store_manager') return {data:false};
          const params=arguments[1] || {};
          if(name==='import_wishlist_records'){
            if(sessionStorage.rejectImport) return {error:{message:'Simulated failure'}};
            const rows=load();
            for(const item of params.p_records) if(!rows.some(r=>r.inventory_item_id===item.id))
              rows.push(makeRow({inventory_item_id:item.id,album_name:item.title,artist:item.artist}));
            store(rows);
            return {data:params.p_records.map(item=>item.id)};
          }
          if(sessionStorage.rejectAvailability) return {error:{message:'Offline'}};
          const rows=load();
          const matching=rows.filter(row=>!params.p_search || String(row.album_name || row.song_title || '').includes(params.p_search));
          return {data:{entries:matching.slice(params.p_offset || 0,(params.p_offset || 0)+12),
            total:rows.length,filtered_total:matching.length,available:0,collected:0,checked_at:new Date().toISOString()}};
        },
        from(table) {
          if (table === 'wishlist_notifications') {
            const history = { select: () => history, order: () => history, is: () => ({count: 21}),
              range: async (start, end) => ({
                count: 21,
                data: Array.from({length: 21}, (_, i) => ({
                  record_label: 'Notice record '+i, created_at: '2026-01-01T12:00:00Z', read_at: null
                })).slice(start, end + 1)
              })
            };
            return history;
          }
          let changes, remove=false, filterId;
          const chain={select:()=>chain,order:()=>chain,limit:()=>chain,
            eq:(key,value)=>{if(key==='id') filterId=value;return chain;},
            insert:async values=>{store([...load(),makeRow(values)]);return {};},
            upsert:async values=>{
              const rows=load();
              if(!rows.some(r=>r.inventory_item_id===values.inventory_item_id))
                rows.push(makeRow({...values,album_name:'Pending record'}));
              store(rows);
              return {};
            },
            update:values=>{changes=values;return chain;},
            delete:()=>{remove=true;return chain;},
            then(resolve){
              const rows=load();
              if(remove) store(rows.filter(row=>row.id!==filterId));
              if(changes) store(rows.map(row=>row.id===filterId?{...row,...changes}:row));
              return Promise.resolve({data:[]}).then(resolve);
            }};
          return chain;
        }
      };
    """
    page.route("**/supabase-config.js", lambda route: route.fulfill(content_type="text/javascript", body=stub))
    page.goto(base + "/wishlist.html")
    expect(page.locator("#wishlist-signin")).to_be_visible()
    page.evaluate("""records => {
        localStorage.setItem('wendell-guest-wishlist', JSON.stringify(records));
        sessionStorage.rejectImport='1';
    }""", [{"id": SECOND_ID, "title": "Earlier save", "artist": "Fixture artist"}])
    page.goto(base + f"/account.html?return=https://example.test&save={PRODUCT_ID}")
    page.get_by_text("Create an account", exact=True).click()
    page.locator("#register-email").fill("fixture@example.test")
    page.locator("#register-password").fill("fixture-password")
    page.locator("#register-confirm").fill("mismatch")
    page.get_by_role("button", name="Create account").click()
    expect(page.locator("#account-status")).to_have_text("Passwords must match.")
    page.locator("#register-confirm").fill("fixture-password")
    page.get_by_role("button", name="Create account").click()
    expect(page.locator("#account-status")).to_have_text("Check your email for the confirmation link.")
    page.locator("#account-email").fill("fixture@example.test")
    page.locator("#account-password").fill("fixture-password")
    page.get_by_role("button", name="Sign in", exact=True).click()
    retry = page.get_by_role("button", name="Retry wishlist sync")
    expect(retry).to_be_visible()
    assert page.evaluate("localStorage.getItem('wendell-guest-wishlist') !== null")
    page.evaluate("delete sessionStorage.rejectImport")
    retry.click()
    expect(page).to_have_url(base + "/wishlist.html")
    expect(page.get_by_role("heading", name="Earlier save")).to_be_visible()
    expect(page.get_by_role("heading", name="Pending record")).to_be_visible()
    assert page.evaluate("localStorage.getItem('wendell-guest-wishlist') === null")
    page.get_by_role("button", name="Add a record").click()
    page.get_by_role("button", name="Save tracking request").click()
    expect(page.locator("#wishlist-status")).to_have_text("Enter at least an album, song, or artist.")
    page.get_by_label("Song or track title").fill("Fixture song")
    page.get_by_role("button", name="Save tracking request").click()
    expect(page.get_by_role("heading", name="Fixture song")).to_be_visible()
    page.get_by_role("button", name="Edit Fixture song").click()
    page.get_by_label("Song or track title").fill("Revised song")
    page.get_by_role("button", name="Save tracking request").click()
    expect(page.get_by_role("heading", name="Revised song")).to_be_visible()
    page.evaluate("sessionStorage.rejectAvailability='1'")
    page.get_by_role("button", name="Refresh availability").click()
    expect(page.locator("#wishlist-status")).to_contain_text("Availability Unavailable")
    page.evaluate("delete sessionStorage.rejectAvailability")
    page.get_by_role("button", name="Refresh availability").click()
    expect(page.get_by_role("heading", name="Revised song")).to_be_visible()
    page.once("dialog", lambda dialog: dialog.accept())
    page.get_by_role("button", name="Remove Revised song from wishlist").click()
    expect(page.get_by_role("heading", name="Revised song")).to_have_count(0)
    page.evaluate("""() => sessionStorage.setItem('test-wishlist', JSON.stringify(
      Array.from({length: 14}, (_, index) => ({id:crypto.randomUUID(), album_name:'Page record '+index,
        products:[],match_count:0,confirmed_count:0}))
    ))""")
    page.get_by_role("button", name="Refresh availability").click()
    expect(page.locator("#wishlist-page-number")).to_have_text("Showing 1–12 of 14")
    page.get_by_role("button", name="Next page").click()
    expect(page.get_by_role("heading", name="Page record 13")).to_be_visible()
    page.get_by_role("searchbox", name="Search wishlist").fill("record 0")
    expect(page.locator("#wishlist-page-number")).to_have_text("Showing 1–1 of 1")
    page.goto(base + "/account.html")
    expect(page.locator("#account-notification-page")).to_have_text("Page 1 of 2")
    expect(page.locator("#account-notification-list li")).to_have_count(20)
    page.get_by_role("button", name="Next notifications").click()
    expect(page.locator("#account-notification-list li")).to_have_count(1)
    expect(page.locator("#account-notification-list")).to_contain_text("Notice record 20")
    page.get_by_role("button", name="Previous notifications").click()
    expect(page.locator("#account-notification-page")).to_have_text("Page 1 of 2")
    page.unroute("**/supabase-config.js")
    print("Authenticated wishlist, registration prompt, failed import recovery, safe redirect, edit, removal and account notification paging passed.")


def published_content(page, base):
    page.route("**/supabase-config.js", lambda route: route.fulfill(
        content_type="text/javascript",
        body="""window.supabaseClient = {
          rpc: async name => name === 'get_published_store_content' ? { data: {
            announcement: { title: '<b>Fixture announcement</b>', link: 'javascript:void(0)' },
            featured: { title: 'Fixture feature', link: 'inventory.html', link_label: 'See fixture inventory' }
          } } : { data: null }
        };""",
    ))
    page.goto(base + "/")
    announcement = page.locator('[data-store-content="announcement"]')
    expect(announcement).to_contain_text("<b>Fixture announcement</b>")
    expect(announcement.locator("a")).to_be_hidden()
    expect(announcement.locator("b")).to_have_count(0)
    expect(page.get_by_role("link", name="See fixture inventory")).to_have_attribute("href", base + "/inventory.html")
    page.unroute("**/supabase-config.js")
    page.reload()
    expect(announcement).to_be_hidden()
    print("Published content, safe links, literal text, and disconnected fallback passed.")


def owner_content_editor(page, base):
    page.route("**/supabase-config.js", lambda route: route.fulfill(
        content_type="text/javascript",
        body="""let draft = null;
        let published = false;
        window.supabaseClient = {
          auth: {
            getSession: async () => ({data:{session:{user:{id:'fixture-owner',email:'owner@example.test'}}}}),
            onAuthStateChange: () => {}
          },
          rpc: async (name, params) => {
            if (name === 'is_store_manager') return {data:true};
            if (name === 'save_store_content_draft') draft = params.p_draft;
            if (name === 'publish_store_content') published = params.p_visible;
            return {data:null};
          },
          from: () => {
            const query = {
              select: () => query, order: () => query, eq: () => query,
              maybeSingle: async () => ({data:draft ? {draft,published_at:published ? 'fixture' : null} : null}),
              then: resolve => resolve({data:[]})
            };
            return query;
          }
        };""",
    ))
    page.goto(base + "/admin.html")
    page.locator('[data-section="content"]').click()
    expect(page.locator("#content-status")).to_have_text("This section is using its built-in content.")
    expect(page.locator('[data-editor-field="title"]')).to_be_hidden()
    page.locator('#content-form textarea[name="body"]').fill("Owner draft fixture")
    page.get_by_role("button", name="Save draft").click()
    expect(page.locator("#content-preview-body")).to_have_text("Owner draft fixture")
    page.get_by_role("button", name="Publish saved draft").click()
    expect(page.locator("#content-status")).to_have_text("Saved draft published.")
    page.get_by_role("button", name="Unpublish").click()
    expect(page.locator("#content-status")).to_contain_text("Unpublished.")
    page.get_by_text("Search and social preview metadata").click()
    seo_form = page.locator("#seo-export-form")
    seo_form.locator("#seo-export-page").select_option("visit.html")
    seo_form.get_by_label("Page title").fill("Owner metadata fixture")
    with page.expect_download() as exported:
        seo_form.get_by_role("button", name="Download page metadata").click()
    assert json.loads(exported.value.path().read_text(encoding="utf-8")) == {
        "visit.html": {"title": "Owner metadata fixture"}
    }
    page.unroute("**/supabase-config.js")
    print("Owner draft form, preview, publication, unpublication, and SEO metadata export passed.")


def main():
    handler = partial(QuietHandler, directory=ROOT)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}"
        with sync_playwright() as playwright:
            executable = os.environ.get("WWR_CHROMIUM_PATH")
            browser = playwright.chromium.launch(executable_path=executable)
            page = browser.new_page()
            page.route("https://**/*", lambda route: route.abort())
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            routes_and_accessibility(page, base)
            navigation_and_gallery(page, base)
            account_navigation(page, base)
            commerce_and_audio(page, base)
            authenticated_wishlist(page, base)
            published_content(page, base)
            owner_content_editor(page, base)
            assert not errors, errors
            browser.close()
        server.shutdown()


if __name__ == "__main__":
    main()
