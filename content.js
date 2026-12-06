// The static page remains the fallback until the owner publishes a section.
window.WendellContent = (() => {
  const fields = {
    home: "Homepage introduction", announcement: "Store announcement", featured: "Featured record",
    picks: "Ziggy’s Picks", loves: "Ziggy Loves", parodies: "Parody Covers",
    events: "After Party event", donny: "Donny’s biography", ziggy: "Ziggy’s biography",
    photos: "Store photograph", hours: "Business hours", contact: "Contact information",
    social: "Social media link", promotion: "Promotion"
  };

  function publicUrl(value, image = false) {
    if (typeof value !== "string" || !value.trim() || value.length > 1800) return "";
    try {
      const url = new URL(value, location.href);
      if (url.username || url.password) return "";
      if (url.protocol === "https:" || (url.protocol === "http:" && url.origin === location.origin)) return url.href;
      if (!image && ["tel:", "mailto:"].includes(url.protocol)) return url.href;
    } catch {
      // An invalid URL leaves the original link or image in place.
    }
    return "";
  }

  function render(section, data) {
    if (!data || typeof data !== "object") return;
    let rendered = false;
    for (const field of ["title", "body"]) {
      const target = section.querySelector(`[data-content-field="${field}"]`);
      if (target && typeof data[field] === "string" && data[field].trim()) {
        target.textContent = data[field];
        target.hidden = false;
        rendered = true;
      }
    }
    const link = section.querySelector('[data-content-field="link"]');
    const linkUrl = publicUrl(data.link);
    if (link && linkUrl) {
      link.href = linkUrl;
      if (typeof data.link_label === "string" && data.link_label.trim()) link.textContent = data.link_label;
      link.hidden = false;
      rendered = true;
    }
    const image = section.querySelector('[data-content-field="image"]');
    const imageUrl = publicUrl(data.image, true);
    if (image && imageUrl && typeof data.image_alt === "string" && data.image_alt.trim()) {
      const previous = { src: image.getAttribute("src"), alt: image.alt, hidden: image.hidden };
      image.addEventListener("error", () => {
        if (previous.src) image.src = previous.src;
        else image.removeAttribute("src");
        image.alt = previous.alt;
        image.hidden = previous.hidden;
      }, { once: true });
      image.alt = data.image_alt;
      image.referrerPolicy = "no-referrer";
      image.src = imageUrl;
      image.hidden = false;
      rendered = true;
    }
    if (rendered) section.hidden = false;
  }

  async function load(client) {
    const sections = [...document.querySelectorAll("[data-store-content]")];
    if (!sections.length) return;
    try {
      const { data, error } = await client.rpc("get_published_store_content", {
        p_slots: [...new Set(sections.map(section => section.dataset.storeContent))]
      });
      if (!error && data) sections.forEach(section => render(section, data[section.dataset.storeContent]));
    } catch {
      // Preserve the static sections if the database is unavailable.
    }
  }

  return { fields, publicUrl, load };
})();
