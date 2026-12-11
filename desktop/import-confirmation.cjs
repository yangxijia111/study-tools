'use strict';

// One coordinator per bridge instance. A preview token is retired only when its
// own commit succeeds; concurrent confirms of that token share one promise.
function createImportConfirmation({ applyImport, createToken, invalidMessage }) {
  let currentPreview = null;
  const inFlight = new Map();

  function preview(bundle, token) {
    currentPreview = { bundle, token: token ?? createToken() };
    return currentPreview.token;
  }

  async function confirm(token) {
    if (!token) throw new Error(invalidMessage);

    const existing = inFlight.get(token);
    if (existing) return existing;

    const selected = currentPreview;
    if (!selected || token !== selected.token || !selected.bundle) throw new Error(invalidMessage);

    const operation = Promise.resolve().then(() => applyImport(selected.bundle));
    inFlight.set(token, operation);
    try {
      const result = await operation;
      if (currentPreview === selected) currentPreview = null;
      return result;
    } finally {
      // A rejected operation leaves the preview live for a deliberate retry.
      // Identity check prevents an older operation touching a replacement entry.
      if (inFlight.get(token) === operation) inFlight.delete(token);
    }
  }

  return { preview, confirm };
}

module.exports = { createImportConfirmation };
