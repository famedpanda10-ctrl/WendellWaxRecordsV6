(() => {
  const client = window.supabaseClient;
  const config = window.WendellContent;
  const byId = id => document.getElementById(id);
  const slot = byId("content-slot");
  const form = byId("content-form");
  const status = byId("content-status");
  const save = form.querySelector('button[type="submit"]');
  const publish = byId("content-publish");
  const unpublish = byId("content-unpublish");
  let request = 0;
  let busy = false;
  let savedDraft;
  let published = false;
  let loaded = false;

  for (const [key, name] of Object.entries(config.fields)) {
    slot.add(new Option(name, key));
  }

  function controls() {
    save.disabled = busy || !loaded;
    publish.disabled = busy || !savedDraft || !Object.keys(savedDraft).length;
    unpublish.disabled = busy || !published;
    slot.disabled = busy;
  }

  function fieldsForSection() {
    if (["home", "hours", "donny", "ziggy"].includes(slot.value)) return ["body"];
    if (slot.value === "announcement") return ["title", "body", "link", "link_label"];
    return ["title", "body", "image", "image_alt", "link", "link_label"];
  }

  function renderDraft() {
    const data = savedDraft || {};
    const fields = fieldsForSection();
    for (const label of form.querySelectorAll("[data-editor-field]")) {
      const field = label.dataset.editorField;
      label.hidden = !fields.includes(field);
      form.elements.namedItem(field).value = data[field] || "";
    }
    byId("content-preview-title").textContent = data.title || "";
    byId("content-preview-body").textContent = data.body || "";
    const image = byId("content-preview-image");
    const src = config.publicUrl(data.image, true);
    image.hidden = !src;
    if (src) image.src = src;
    else image.removeAttribute("src");
    image.alt = data.image_alt || "";
    byId("content-preview-link").textContent = data.link ? [data.link_label, data.link].filter(Boolean).join(" · ") : "";
    controls();
  }

  async function loadDraft(message = "") {
    if (!client) return;
    const version = ++request;
    busy = true;
    loaded = false;
    savedDraft = null;
    published = false;
    status.textContent = "Loading website content…";
    renderDraft();
    try {
      const { data, error } = await client.from("store_content")
        .select("draft,published_at").eq("slot", slot.value).maybeSingle();
      if (version !== request) return;
      if (error) throw error;
      loaded = true;
      savedDraft = data?.draft || null;
      published = Boolean(data?.published_at);
      status.textContent = message || (published ? "This section has a published version." : "This section is using its built-in content.");
    } catch {
      if (version === request) status.textContent = "The content could not be loaded.";
    } finally {
      if (version === request) {
        busy = false;
        renderDraft();
      }
    }
  }

  form.addEventListener("input", () => { publish.disabled = true; });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!loaded || busy) return;
    const key = slot.value;
    const version = request;
    const values = {};
    for (const field of fieldsForSection()) {
      const value = form.elements.namedItem(field).value.trim();
      if (value) values[field] = value;
    }
    if ((values.image && (!config.publicUrl(values.image, true) || !values.image_alt)) ||
        (values.link && !config.publicUrl(values.link))) {
      status.textContent = "Use a safe URL and add a description for the photo.";
      return;
    }
    busy = true;
    controls();
    try {
      const { error } = await client.rpc("save_store_content_draft", { p_slot: key, p_draft: values });
      if (error) throw error;
      if (version === request) await loadDraft("Draft saved.");
    } catch {
      if (version !== request) return;
      status.textContent = "The draft could not be saved. Try again.";
      busy = false;
      controls();
    }
  });

  async function setVisible(visible) {
    if (!loaded || busy) return;
    const version = request;
    busy = true;
    controls();
    try {
      const { error } = await client.rpc("publish_store_content", { p_slot: slot.value, p_visible: visible });
      if (error) throw error;
      if (version === request) await loadDraft(visible ? "Saved draft published." : "Unpublished. The built-in content is used again.");
    } catch {
      if (version !== request) return;
      status.textContent = "The publication status could not be changed.";
      busy = false;
      controls();
    }
  }

  publish.addEventListener("click", () => setVisible(true));
  unpublish.addEventListener("click", () => setVisible(false));
  slot.addEventListener("change", () => loadDraft());
  document.querySelector('[data-section="content"]').addEventListener("click", () => loadDraft());
  byId("manager-panel").addEventListener("manager-session-ended", () => {
    request++;
    savedDraft = null;
    published = false;
    loaded = false;
    busy = false;
    status.textContent = "";
    renderDraft();
  });
  const seoForm = byId("seo-export-form");
  const seoStatus = byId("seo-export-status");
  seoForm.addEventListener("submit", event => {
    event.preventDefault();
    const input = new FormData(seoForm);
    const values = {};
    for (const field of ["title", "description", "sharing", "image", "alt"]) {
      const value = input.get(field).trim();
      if (value) values[field] = value;
    }
    if (Object.values(values).some(value => /[\x00-\x1f]/.test(value))) {
      seoStatus.textContent = "Enter each value on one line.";
      return;
    }
    if (values.image) {
      const url = config.publicUrl(values.image, true);
      if (!url?.startsWith("https:") || !values.alt || !input.get("width") || !input.get("height")) {
        seoStatus.textContent = "Enter an HTTPS image URL, description, width, and height.";
        return;
      }
      values.image = url;
      values.width = Number(input.get("width"));
      values.height = Number(input.get("height"));
    } else if (values.alt || input.get("width") || input.get("height")) {
      seoStatus.textContent = "Add an image URL to change the default image details.";
      return;
    }
    const data = JSON.stringify({ [input.get("page")]: values }, null, 2);
    const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "seo-page-metadata.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    seoStatus.textContent = "Metadata downloaded for the next site release.";
  });
  byId("manager-panel").addEventListener("manager-session-ended", () => {
    seoForm.reset();
    seoStatus.textContent = "";
  });
})();
