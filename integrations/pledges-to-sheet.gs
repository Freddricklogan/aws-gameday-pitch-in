/**
 * Pitch-In pledges -> Google Sheet
 *
 * Paste this into the budget sheet's Apps Script editor. Each new pledge,
 * status change or delete on the Pitch-In site is written to the "Pledges" tab,
 * matched by the Pledge ID column (L).
 *
 * One-time setup:
 *  1. Deploy as a web app (execute as you, access: anyone). Approve the Google prompt.
 *  2. Run setup() once. It makes a private token and logs the full webhook link.
 *  3. In Supabase, add a database webhook on the pledges table (insert, update, delete)
 *     that POSTs to that link.
 */
const SHEET_NAME = 'Pledges';
const FIRST_ROW = 6;            // data starts under the header in row 5
const ID_COL = 12;              // column L
const SUPABASE_URL = 'https://zzpvgpdlmywouqblhqwd.supabase.co';
const SUPABASE_PUBLIC_KEY = 'sb_publishable_vEkiciMMITayH6mBtLZEtQ_YkV5FF6j'; // same public key the site uses; items are public

function setup() {
  const props = PropertiesService.getScriptProperties();
  let token = props.getProperty('TOKEN');
  if (!token) { token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''); props.setProperty('TOKEN', token); }
  const url = ScriptApp.getService().getUrl();
  if (url) Logger.log('Webhook link for Supabase: ' + url + '?token=' + token);
  else Logger.log('Deploy as a web app first, then run setup again to get the full webhook link.');
}

function doPost(e) {
  const token = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!token || !e || !e.parameter || e.parameter.token !== token) return reply_({ ok: false });
  let body;
  try { body = JSON.parse((e.postData && e.postData.contents) || '{}'); } catch (err) { return reply_({ ok: false }); }
  if (body.table !== 'pledges') return reply_({ ok: true, skipped: true });
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (body.type === 'DELETE' && body.old_record) markDeleted_(body.old_record.id);
    else if (body.record) upsert_(body.record);
  } finally { lock.releaseLock(); }
  return reply_({ ok: true });
}

function upsert_(r) {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_NAME);
  const item = r.item_id ? itemById_(r.item_id) : null;
  const est = r.est_value != null ? Number(r.est_value) : (item ? Math.round(r.quantity * item.unit_price * 100) / 100 : '');
  const name = [r.first_name, r.last_name].filter(Boolean).join(' ');
  const row = [
    r.created_at ? new Date(r.created_at) : new Date(),
    safe_(name), safe_(r.organization), safe_(r.email), safe_(r.phone),
    safe_(item ? item.name : (r.custom_item || '')), safe_(r.method), r.quantity || '', est,
    safe_(r.status), safe_(r.note), String(r.id)
  ];
  const at = rowFor_(sh, r.id);
  if (at) sh.getRange(at, 1, 1, row.length).setValues([row]);
  else sh.getRange(Math.max(FIRST_ROW, sh.getLastRow() + 1), 1, 1, row.length).setValues([row]);
}

function markDeleted_(id) {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_NAME);
  const at = rowFor_(sh, id);
  if (at) sh.getRange(at, 10).setValue('deleted');
}

function rowFor_(sh, id) {
  const last = sh.getLastRow();
  if (last < FIRST_ROW) return 0;
  const ids = sh.getRange(FIRST_ROW, ID_COL, last - FIRST_ROW + 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return FIRST_ROW + i;
  return 0;
}

function itemById_(id) {
  const res = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/items?select=id,name,unit_price&id=eq.' + encodeURIComponent(id), {
    headers: { apikey: SUPABASE_PUBLIC_KEY, Authorization: 'Bearer ' + SUPABASE_PUBLIC_KEY }, muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) return null;
  const list = JSON.parse(res.getContentText());
  return list[0] || null;
}

// Text typed by visitors never runs as a formula in the sheet.
function safe_(v) { const s = v == null ? '' : String(v); return /^[=+\-@]/.test(s) ? "'" + s : s; }

function reply_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
