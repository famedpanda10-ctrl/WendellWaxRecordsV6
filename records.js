window.WendellRecords = (() => {
  const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const legacyKey = "wendell-guest-wishlist";
  const claimKey = "wendell-wishlist-import-owner";
  const recentKey = "wendell-recent-records";
  const db = window.supabaseClient;
  let session = null;
  let saved = new Set();
  let pending = null;
  let authReady = !db?.auth?.onAuthStateChange;
  let pendingRecent = null;

  function readKey(key, storage = localStorage) {
    try {
      const items = JSON.parse(storage.getItem(key) || "[]");
      if (!Array.isArray(items)) return [];
      const unique = new Map();
      for (const item of items.slice(0, 100)) {
        if (!validId(item?.id)) continue;
        const id = item.id.toLowerCase();
        if (!unique.has(id)) unique.set(id, {
          id,
          title: typeof item.title === "string" ? item.title.slice(0, 240) : "",
          artist: typeof item.artist === "string" ? item.artist.slice(0, 160) : ""
        });
      }
      return [...unique.values()];
    } catch {
      return [];
    }
  }

  function validId(id) { return typeof id === "string" && idPattern.test(id); }

  function remember(record) {
    if (!validId(record?.id)) return;
    if (!authReady) {
      pendingRecent = record;
      return;
    }
    try {
      const key = session?.user?.id ? `${recentKey}:${session.user.id}` : recentKey;
      const storage = session?.user?.id ? sessionStorage : localStorage;
      storage.setItem(key, JSON.stringify([
        { id: record.id.toLowerCase(), title: String(record.title || "Untitled record").slice(0, 240),
          artist: String(record.artist || "").slice(0, 160) },
        ...readKey(key, storage).filter(item => item.id !== record.id.toLowerCase())
      ].slice(0, 5)));
    } catch {
      // Recent history is optional when browser storage is unavailable.
    }
  }

  function accountUrl(id, destination = "wishlist") {
    const url = new URL("account.html", location.href);
    url.searchParams.set("return", destination === "product" && validId(id) ? "product" : "wishlist");
    if (validId(id)) url.searchParams.set("save", id);
    return url;
  }

  async function importLegacy(userId) {
    if (!readKey(legacyKey).length) return { count: 0 };
    // Keep browser saves until an exclusive claim and database confirmation succeed.
    if (!navigator.locks) return { count: 0, failed: true };
    return navigator.locks.request("wendell-wishlist-import", () => importClaimedLegacy(userId))
      .catch(() => ({ count: 0, failed: true }));
  }

  async function importClaimedLegacy(userId) {
    const legacy = readKey(legacyKey);
    if (!legacy.length) return { count: 0 };
    try {
      const owner = localStorage.getItem(claimKey);
      if (owner && owner !== userId) return { count: 0, blocked: true };
      localStorage.setItem(claimKey, userId);
      const { data, error } = await db.rpc("import_wishlist_records", { p_records: legacy, p_expected_user: userId });
      if (error) throw error;
      const confirmed = new Set(Array.isArray(data) ? data : []);
      const remaining = readKey(legacyKey).filter(item => !confirmed.has(item.id));
      if (remaining.length) localStorage.setItem(legacyKey, JSON.stringify(remaining));
      else {
        localStorage.removeItem(legacyKey);
        localStorage.removeItem(claimKey);
      }
      return { count: confirmed.size, failed: remaining.length > 0 };
    } catch {
      return { count: 0, failed: true };
    }
  }

  async function saveProduct(userId, id) {
    const { error } = await db.from("customer_wishlist")
      .upsert({ user_id: userId, inventory_item_id: id }, { onConflict: "user_id,inventory_item_id", ignoreDuplicates: true });
    if (error) throw error;
  }

  function refresh() {
    const state = { ids: saved };
    document.querySelectorAll("[data-saved-record]").forEach(control => {
      const isSaved = state.ids.has(control.dataset.savedRecord);
      control.textContent = isSaved ? "Saved" : "Save record";
      control.setAttribute("aria-pressed", String(isSaved));
    });
  }

  if (db?.auth?.onAuthStateChange) {
    db.auth.onAuthStateChange((_event, nextSession) => {
      session = nextSession;
      authReady = true;
      if (pendingRecent) {
        remember(pendingRecent);
        pendingRecent = null;
      }
      saved = new Set();
      refresh();
      const userId = nextSession?.user?.id;
      if (!userId || !document.querySelector("#inventory-grid, #product-detail")) return;
      pending = new Promise(resolve => setTimeout(resolve, 0)).then(async () => {
        try {
          const { data, error } = await db.from("customer_wishlist").select("inventory_item_id").eq("user_id", userId);
          if (session !== nextSession || error) return;
          saved = new Set((data || []).map(row => row.inventory_item_id).filter(Boolean));
          refresh();
        } catch {
          // Saving still works when reading the current saved state fails.
        }
      });
    });
  }

  function button(record) {
    const id = validId(record?.id) ? record.id.toLowerCase() : "";
    const control = document.createElement("button");
    control.type = "button";
    control.className = "record-action";
    control.disabled = !id;
    control.dataset.savedRecord = id;
    control.textContent = saved.has(id) ? "Saved" : "Save record";
    control.setAttribute("aria-pressed", String(saved.has(id)));
    control.setAttribute("aria-label", `Wishlist for ${record.title || "this record"}`);
    control.addEventListener("click", async () => {
      if (!session?.user) {
        location.assign(accountUrl(id, location.pathname.endsWith("/product.html") ? "product" : "wishlist"));
        return;
      }
      const active = session;
      const status = document.querySelector("#wishlist-action-status");
      control.disabled = true;
      try {
        if (pending) await pending;
        if (session !== active) return;
        const wasSaved = saved.has(id);
        if (wasSaved) {
          const { error } = await db.from("customer_wishlist").delete()
            .eq("user_id", active.user.id).eq("inventory_item_id", id);
          if (error) throw error;
        } else {
          await saveProduct(active.user.id, id);
        }
        if (session !== active) return;
        if (wasSaved) saved.delete(id);
        else saved.add(id);
        refresh();
        window.dispatchEvent(new Event("wendell-wishlist-change"));
        if (status) status.textContent = wasSaved ? "Record removed from your wishlist." : "Record saved to your wishlist.";
      } catch {
        if (status) status.textContent = "Your wishlist could not be updated. Please try again.";
      } finally {
        control.disabled = false;
      }
    });
    return control;
  }

  return { validId, remember, recent: () => session?.user?.id
    ? readKey(`${recentKey}:${session.user.id}`, sessionStorage) : readKey(recentKey), accountUrl, importLegacy, saveProduct, button };
})();
