// share-file.js — hand a backup / export file to the device, on any device.
//
// iPad / iPhone: the share sheet with the .json file (Save to Files, Mail…).
// Android (Chrome): its share sheet refuses .json files ("Permission denied")
// and only shares a short list of types, so it gets the same text as a .txt
// file instead — and if sharing isn't possible at all, the file is saved to
// Downloads. Restore reads the content, whatever the file is called.
//
// The share must start within a moment of the tap (browsers drop the tap's
// permission after a few seconds or a long wait), so callers build the text
// first, ideally as the finger goes down.

export const isApple = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function download(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = file.name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// → 'shared' | 'downloaded'. Throws AbortError if the pilot closed the sheet.
export async function shareFile(text, name, { title = name, mime = 'application/json' } = {}) {
  const main = new File([text], name, { type: mime });
  const plain = new File([text], name.replace(/\.json$/i, '') + '.txt', { type: 'text/plain' });
  const tries = isApple() ? [main] : [main, plain];
  let lastErr = null;
  for (const f of tries) {
    let ok = false;
    try { ok = !!navigator.canShare?.({ files: [f] }); } catch {}
    if (!ok) continue;
    try { await navigator.share({ files: [f], title }); return 'shared'; }
    catch (err) {
      if (err?.name === 'AbortError') throw err;
      lastErr = err;                       // NotAllowedError on Android → the next way
    }
  }
  // Never download inside an iPad Home Screen app: that page traps the pilot.
  if (isApple() && navigator.standalone === true) throw lastErr || new Error('This iPad won’t share files from the app');
  download(main);
  return 'downloaded';
}
