// Thirty cart lines with UUIDs, quantities and an email fit comfortably in 16 KiB.
const MAX_CHECKOUT_BODY_BYTES = 16 * 1024;

export async function readCheckoutBody(request) {
  if (Number(request.headers.get("content-length")) > MAX_CHECKOUT_BODY_BYTES) {
    return { status: 413, error: "Checkout request is too large." };
  }
  if (!request.body) {
    return { status: 400, error: "Invalid JSON request body." };
  }

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_CHECKOUT_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return { status: 413, error: "Checkout request is too large." };
      }
      text += decoder.decode(value, { stream: true });
    }
    return { body: JSON.parse(text + decoder.decode()) };
  } catch {
    void reader.cancel().catch(() => {});
    return { status: 400, error: "Invalid JSON request body." };
  } finally {
    reader.releaseLock();
  }
}
