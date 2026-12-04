// JavaScript for Automation — run by social-notes-sync.sh as
//   FC_FOLDER="AIRPORTS B" osascript -l JavaScript read-notes.js
//
// Prints the folder's notes as JSON: [{ title, html }, …]. READ-ONLY: it
// never creates, edits, moves or deletes a note.
ObjC.import('stdlib');

function run() {
  const want = ObjC.unwrap($.getenv('FC_FOLDER') || '').trim().toUpperCase();
  const Notes = Application('Notes');
  const folder = Notes.folders().find(f => f.name().trim().toUpperCase() === want);
  if (!folder) return JSON.stringify({ error: 'folder not found: ' + want });
  return JSON.stringify(folder.notes().map(n => ({
    title: n.name(),
    // Pictures stay in (Notes inlines them as base64 data URIs);
    // notes-to-feed.py takes them out, shrinks them, and leaves a marker.
    html: n.body(),
    // When the note was last edited in Notes (read only) — shown in the app
    // as "Updated …" under the Social note.
    modified: (() => { try { return n.modificationDate().toISOString(); } catch (e) { return ''; } })(),
  })));
}
