// Guest record lists are local to this browser. They carry no prices or stock claims.
window.WendellRecords = (() => {
  const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const listNames = { saved: "wendell-guest-wishlist", recent: "wendell-recent-records" };

  function normalize(record) {
    if (typeof record?.id !== "string" || !idPattern.test(record.id)) return null;
    return {
      id: record.id.toLowerCase(),
      title: typeof record.title === "string" ? record.title.slice(0, 240) : "Untitled record",
      artist: typeof record.artist === "string" ? record.artist.slice(0, 160) : ""
    };
  }

  function read(list) {
    try {
      const records = JSON.parse(localStorage.getItem(listNames[list]) || "[]");
      const unique = new Map();
      if (Array.isArray(records)) {
        for (const record of records.slice(0, 100)) {
          const normalized = normalize(record);
          if (normalized && !unique.has(normalized.id)) unique.set(normalized.id, normalized);
        }
      }
      return [...unique.values()];
    } catch {
      return [];
    }
  }

  function write(list, records) {
    try {
      localStorage.setItem(listNames[list], JSON.stringify(records));
    } catch {
      return false;
    }
    window.dispatchEvent(new Event("wendell-record-lists-updated"));
    return true;
  }

  function remove(id) {
    return write("saved", read("saved").filter(entry => entry.id !== id));
  }

  function save(record) {
    const entry = normalize(record);
    if (!entry) return false;
    const saved = read("saved");
    if (saved.some(item => item.id === entry.id)) return true;
    if (saved.length >= 100) return false;
    return write("saved", [entry, ...saved]);
  }

  function remember(record) {
    const entry = normalize(record);
    if (entry) write("recent", [entry, ...read("recent").filter(item => item.id !== entry.id)].slice(0, 5));
  }

  function button(record) {
    const entry = normalize(record);
    const control = document.createElement("button");
    control.type = "button";
    control.className = "record-action guest-save";
    if (!entry) {
      control.disabled = true;
      control.textContent = "Save unavailable";
      return control;
    }
    const refresh = () => {
      const saved = read("saved").some(item => item.id === entry.id);
      control.setAttribute("aria-pressed", String(saved));
      control.setAttribute("aria-label", `Save ${entry.title} to guest wishlist`);
      control.textContent = saved ? "Saved" : "Save record";
    };
    control.dataset.savedRecord = entry.id;
    control.addEventListener("click", () => {
      const saved = read("saved").some(item => item.id === entry.id);
      const ok = saved ? remove(entry.id) : save(entry);
      const status = document.querySelector("#guest-wishlist-status");
      if (status) status.textContent = ok
        ? (saved ? "Record removed from your wishlist." : "Record saved to your wishlist.")
        : "The wishlist could not be updated. Check browser storage or remove a saved record.";
      if (ok) refresh();
    });
    refresh();
    return control;
  }

  function refreshButtons() {
    const ids = new Set(read("saved").map(entry => entry.id));
    document.querySelectorAll("[data-saved-record]").forEach(button => {
      const saved = ids.has(button.dataset.savedRecord);
      button.setAttribute("aria-pressed", String(saved));
      button.textContent = saved ? "Saved" : "Save record";
    });
  }

  window.addEventListener("storage", event => {
    if (event.key === null || Object.values(listNames).includes(event.key)) {
      window.dispatchEvent(new Event("wendell-record-lists-updated"));
    }
  });
  window.addEventListener("wendell-record-lists-updated", refreshButtons);
  return { read, remove, remember, button };
})();
