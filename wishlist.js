const wishlist = document.querySelector("#guest-wishlist");
const wishlistStatus = document.querySelector("#guest-wishlist-status");

function renderGuestWishlist() {
  const records = window.WendellRecords.read("saved");
  document.querySelector("#wishlist-empty").hidden = records.length > 0;
  wishlist.replaceChildren();
  for (const record of records) {
    const row = document.createElement("li");
    const link = document.createElement("a");
    link.href = `product.html?id=${encodeURIComponent(record.id)}`;
    link.textContent = [record.title, record.artist].filter(Boolean).join(" · ");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "record-action";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", `Remove ${record.title} from wishlist`);
    remove.addEventListener("click", () => {
      const index = [...wishlist.children].indexOf(row);
      if (window.WendellRecords.remove(record.id)) {
        wishlistStatus.textContent = "Record removed.";
        (wishlist.children[Math.min(index, wishlist.children.length - 1)]?.querySelector("button") ||
          document.querySelector("#wishlist-browse")).focus();
      } else {
        wishlistStatus.textContent = "The wishlist could not be updated.";
      }
    });
    row.append(link, remove);
    wishlist.append(row);
  }
}
window.addEventListener("wendell-record-lists-updated", renderGuestWishlist);
renderGuestWishlist();
