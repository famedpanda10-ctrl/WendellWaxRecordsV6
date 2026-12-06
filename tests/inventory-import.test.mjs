import assert from "node:assert/strict";
import test from "node:test";
import { parseInventoryCsv } from "../inventory-import.mjs";

test("reads quoted record descriptions and defaults new listings to offline", () => {
  const [row] = parseInventoryCsv('\uFEFFtitle,sku,quantity,price\r\n"Title, ""record""",001,2,12.50\r\n');
  assert.equal(row.title, 'Title, "record"');
  assert.equal(row.sku, "001");
  assert.equal(row.quantity, 2);
  assert.equal(row.price, 12.5);
  assert.equal(row.is_available_online, false);
});

test("rejects duplicate SKUs, unsupported columns, misaligned rows, and unsafe values", () => {
  assert.throws(() => parseInventoryCsv("title,sku\nA,X\nB,X"), /repeated/);
  assert.throws(() => parseInventoryCsv("title,reserved_quantity\nA,1"), /supported/);
  assert.throws(() => parseInventoryCsv("title,price\nA,1,2"), /column count/);
  assert.throws(() => parseInventoryCsv("title,quantity\nA,-1"), /whole quantity/);
  assert.throws(() => parseInventoryCsv('title\n"Unclosed'), /unfinished/);
});
