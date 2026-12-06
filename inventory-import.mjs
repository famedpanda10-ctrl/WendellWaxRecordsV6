// Parse a bounded CSV, including quoted newlines and doubled quotes.
export function parseInventoryCsv(source) {
  if (source.length > 250000) throw Error("Use a CSV under 250 KB.");
  const text = source.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], value = "", quoted = false, closed = false;
  const finishField = () => {
    row.push(value.trim());
    value = "";
    closed = false;
  };
  const finishRow = () => {
    finishField();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { value += char; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else value += char;
    } else if (char === "," || char === "\n" || char === "\r") {
      if (char === ",") finishField();
      else {
        finishRow();
        if (char === "\r" && text[i + 1] === "\n") i++;
      }
    } else if (closed) {
      if (!/\s/.test(char)) throw Error("Unexpected text after a quoted CSV field.");
    } else if (char === '"') {
      if (value.trim()) throw Error("Quote an entire CSV field.");
      value = "";
      quoted = true;
    } else value += char;
  }
  if (quoted) throw Error("A quoted CSV field is unfinished.");
  finishRow();
  const header = rows.shift()?.map(column => column.toLowerCase()) || [];
  const allowed = ["title", "artist", "sku", "genre", "format", "condition", "price", "quantity", "is_available_online", "featured"];
  if (!header.includes("title") || new Set(header).size !== header.length || header.some(column => !allowed.includes(column))) {
    throw Error("Use a unique title column and supported inventory headers only.");
  }
  if (!rows.length || rows.length > 100) throw Error("Import between 1 and 100 records at a time.");
  const skus = new Set();
  return rows.map((fields, index) => {
    const line = index + 2;
    const error = message => { throw Error(`Record ${line}: ${message}`); };
    if (fields.length !== header.length) error("column count does not match the header.");
    const data = Object.fromEntries(header.map((key, column) => [key, fields[column]]));
    if (!data.title || data.title.length > 120) error("enter a title of 1–120 characters.");
    if ((data.artist || "").length > 120) error("artist is limited to 120 characters.");
    for (const key of ["sku", "genre", "format", "condition"]) {
      if ((data[key] || "").length > 80) error(`${key} is limited to 80 characters.`);
    }
    if (data.sku && skus.has(data.sku)) error("SKU is repeated in this file.");
    if (data.sku) skus.add(data.sku);
    if (data.quantity && (!/^\d+$/.test(data.quantity) || Number(data.quantity) > 2147483647)) error("enter a valid whole quantity.");
    if (data.price && (!/^\d+(?:\.\d{1,2})?$/.test(data.price) || Number(data.price) > 999999.99)) error("enter a valid dollar price.");
    for (const key of ["is_available_online", "featured"]) {
      data[key] = String(data[key] || "").toLowerCase();
      if (data[key] && !["true", "false"].includes(data[key])) error(`${key} must be true or false.`);
    }
    return {
      title: data.title, artist: data.artist || "", sku: data.sku || null, genre: data.genre || null,
      format: data.format || null, condition: data.condition || null,
      price: data.price ? Number(data.price) : null, quantity: Number(data.quantity || 0),
      is_available_online: data.is_available_online === "true", featured: data.featured === "true"
    };
  });
}
