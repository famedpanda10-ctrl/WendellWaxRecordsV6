// Reuse the same native dialog for a single product image or an editorial gallery.
(() => {
  let dialog;
  let opener;
  let images;
  let index;
  let controls;

  function showImage() {
    const source = images[index];
    controls.image.src = source.dataset.fullArt || source.currentSrc || source.src;
    controls.image.alt = source.alt;
    controls.caption.textContent = images.length > 1 ? `${index + 1} of ${images.length} · ${source.alt}` : source.alt;
    controls.previous.disabled = index === 0;
    controls.next.disabled = index === images.length - 1;
  }

  function buildDialog() {
    dialog = document.createElement("dialog");
    dialog.className = "artwork-dialog";
    dialog.setAttribute("aria-label", "Artwork viewer");
    dialog.innerHTML = `
      <div class="artwork-toolbar">
        <button type="button" class="record-action" data-close autofocus>Close</button>
        <button type="button" class="record-action" data-previous>Previous</button>
        <button type="button" class="record-action" data-next>Next</button>
      </div>
      <figure><img alt=""><figcaption aria-live="polite"></figcaption></figure>`;
    controls = {
      image: dialog.querySelector("img"),
      caption: dialog.querySelector("figcaption"),
      previous: dialog.querySelector("[data-previous]"),
      next: dialog.querySelector("[data-next]")
    };
    function move(delta) {
      const nextIndex = index + delta;
      if (nextIndex >= 0 && nextIndex < images.length) {
        index = nextIndex;
        const active = document.activeElement;
        showImage();
        if (active?.disabled) {
          (delta < 0 ? controls.next : controls.previous).focus();
        }
      }
    }
    controls.previous.addEventListener("click", () => move(-1));
    controls.next.addEventListener("click", () => move(1));
    dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener("keydown", event => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        move(event.key === "ArrowLeft" ? -1 : 1);
      }
    });
    dialog.addEventListener("close", () => {
      document.body.classList.remove("artwork-viewing");
      controls.image.removeAttribute("src");
      opener?.focus();
    });
    document.body.append(dialog);
  }

  function open(items, start, trigger) {
    if (!dialog) buildDialog();
    images = items;
    index = start;
    opener = trigger;
    controls.previous.hidden = images.length === 1;
    controls.next.hidden = images.length === 1;
    showImage();
    dialog.showModal();
    document.body.classList.add("artwork-viewing");
  }

  const galleryImages = [...document.querySelectorAll(".art-gallery .art-card > img")];
  galleryImages.forEach((image, position) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "artwork-trigger";
    const title = image.closest("figure").querySelector("figcaption b")?.textContent || image.alt;
    button.setAttribute("aria-label", `Enlarge ${title}`);
    image.before(button);
    button.append(image);
    button.addEventListener("click", () => open(galleryImages, position, button));
  });

  const productTrigger = document.querySelector("#product-image-zoom");
  if (productTrigger) {
    productTrigger.addEventListener("click", () => {
      const image = document.querySelector("#product-image");
      if (image.naturalWidth) open([image], 0, productTrigger);
    });
  }
})();
