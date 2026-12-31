/* CricVerse archive. Saves finished matches and tournaments to this Google Sheet.
 * Only the Google account that owns this script can save. */
const FIREBASE_API_KEY = 'PASTE_YOUR_FIREBASE_API_KEY';

function doPost(e) {
  const lock = LockService.getScriptLock();
  let reply;
  try {
    const request = JSON.parse(e.postData.contents);
    checkOwner(request.idToken);
    lock.waitLock(20000);
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const saved = request.tables.map(table => replaceRows(book, table));
    SpreadsheetApp.flush();
    reply = { ok: true, saved: saved, tabs: book.getSheets().map(sheet => sheet.getName()) };
  } catch (err) {
    reply = { ok: false, error: err.message };
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput(JSON.stringify(reply)).setMimeType(ContentService.MimeType.JSON);
}

/* Google confirms who is signed in, so no password is stored in the website. */
function checkOwner(idToken) {
  const response = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true
  });
  const user = (JSON.parse(response.getContentText()).users || [])[0];
  if (!user) throw new Error('Sign-in could not be checked. Check the API key in Code.gs, then sign in again.');
  if (!user.emailVerified || user.email.toLowerCase() !== Session.getEffectiveUser().getEmail().toLowerCase()) {
    throw new Error('Only the owner of the Google Sheet can save to it');
  }
}

/* Adds the new rows before removing old ones with the same id, so saving twice never duplicates. */
function replaceRows(book, table) {
  const sheet = book.getSheetByName(table.tab);
  if (!sheet) throw new Error('The "' + table.tab + '" tab is missing from the Google Sheet');
  const data = sheet.getDataRange().getValues(), headers = data[0], keyColumn = headers.indexOf(table.key);
  [table.key].concat(Object.keys(table.rows[0] || {})).forEach(name => {
    if (headers.indexOf(name) < 0) throw new Error('The "' + name + '" column is missing from the "' + table.tab + '" tab');
  });
  const oldRows = data.map((row, i) => i > 0 && String(row[keyColumn]) === table.id ? i + 1 : 0).filter(Boolean);
  if (table.rows.length) {
    const start = sheet.getLastRow() + 1, extra = start + table.rows.length - 1 - sheet.getMaxRows();
    if (extra > 0) sheet.insertRowsAfter(sheet.getMaxRows(), extra);
    // The leading apostrophe keeps text as text, so a name can never run as a formula.
    sheet.getRange(start, 1, table.rows.length, headers.length).setValues(table.rows.map(row => headers.map(name => {
      const value = row[name];
      return value === undefined || value === null ? '' : typeof value === 'string' && value ? "'" + value : value;
    })));
  }
  oldRows.reverse().forEach(row => sheet.deleteRow(row));
  return table.rows.length;
}
