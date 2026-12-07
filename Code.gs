/**
 * WebSling 2026 registration API.
 * Set Script Properties:
 *   SPREADSHEET_ID = your Google Sheet ID
 *   API_SECRET     = long random secret shared with Flask's APPS_SCRIPT_API_KEY
 *
 * Deploy as Web app: Execute as Me; access: Anyone.
 * The shared API secret protects the public web-app endpoint.
 */
const USERS_TAB = "Users";
const REG_TAB = "Registrations";
const USER_HEADERS = ["User_ID", "Leader_Email", "Password_Hash", "Created_At"];
const REG_HEADERS = ["Registration_ID", "Event_Name", "Leader_Email", "Member_1_Name",
  "Member_1_Email", "Member_2_Name", "Member_2_Email", "Updated_At"];

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function setupSheets_() {
  const id = PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");
  if (!id) throw new Error("Missing SPREADSHEET_ID in Script Properties.");
  const ss = SpreadsheetApp.openById(id);
  let users = ss.getSheetByName(USERS_TAB);
  if (!users) users = ss.insertSheet(USERS_TAB);
  let regs = ss.getSheetByName(REG_TAB);
  if (!regs) regs = ss.insertSheet(REG_TAB);
  if (users.getLastRow() === 0) users.appendRow(USER_HEADERS);
  if (regs.getLastRow() === 0) regs.appendRow(REG_HEADERS);
  return {ss, users, regs};
}

function norm_(v) { return String(v || "").trim().toLowerCase(); }
function eventNorm_(v) { return String(v || "").trim().toUpperCase(); }
function rowToRegistration_(r) {
  return {
    registration_id: String(r[0]), event_name: String(r[1]),
    leader_email: String(r[2]), member_1_name: String(r[3]),
    member_1_email: String(r[4]), member_2_name: String(r[5]),
    member_2_email: String(r[6]), updated_at: String(r[7])
  };
}
function registrations_(sheet) {
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, REG_HEADERS.length)
    .getValues().map(rowToRegistration_);
}
function conflict_(rows, eventName, emails, excludeId) {
  const event = eventNorm_(eventName);
  for (const row of rows) {
    if (eventNorm_(row.event_name) !== event || String(row.registration_id) === String(excludeId || "")) continue;
    const occupied = [row.leader_email, row.member_1_email, row.member_2_email].map(norm_);
    for (const email of emails) {
      if (occupied.includes(norm_(email))) return norm_(email);
    }
  }
  return "";
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || "health";
    if (action === "health") return jsonOut({ok: true, service: "WebSling 2026 API"});
    return jsonOut({ok: false, error: "Unsupported GET action."});
  } catch (err) {
    return jsonOut({ok: false, error: err.message});
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    const expected = PropertiesService.getScriptProperties().getProperty("API_SECRET");
    if (!expected || body.api_key !== expected) return jsonOut({ok: false, error: "Unauthorized API request."});

    const action = String(body.action || "");
    const {users, regs} = setupSheets_();

    if (action === "register_user") {
      const email = norm_(body.leader_email);
      if (!email || !body.password_hash) throw new Error("Email and password hash are required.");
      lock.waitLock(15000);
      try {
        const existing = users.getLastRow() > 1
          ? users.getRange(2, 2, users.getLastRow() - 1, 1).getValues().flat().map(norm_) : [];
        if (existing.includes(email)) throw new Error("An account with this email already exists.");
        users.appendRow([body.user_id, email, body.password_hash, new Date()]);
      } finally { lock.releaseLock(); }
      return jsonOut({ok: true, message: "Account created."});
    }

    if (action === "login_user") {
      const email = norm_(body.leader_email);
      if (users.getLastRow() < 2) throw new Error("Account not found.");
      const data = users.getRange(2, 1, users.getLastRow() - 1, USER_HEADERS.length).getValues();
      const found = data.find(r => norm_(r[1]) === email);
      if (!found) throw new Error("Account not found.");
      return jsonOut({ok: true, password_hash: String(found[2])});
    }

    if (action === "get_teams") {
      const email = norm_(body.leader_email);
      const own = registrations_(regs).filter(r => norm_(r.leader_email) === email);
      return jsonOut({ok: true, registrations: own});
    }

    if (action === "register_team") {
      const event = eventNorm_(body.event_name);
      const emails = [body.leader_email, body.member_1_email, body.member_2_email].map(norm_);
      if (!event || emails.some(x => !x)) throw new Error("Event and all three email addresses are required.");
      lock.waitLock(15000);
      try {
        const rows = registrations_(regs);
        const clash = conflict_(rows, event, emails, "");
        if (clash) throw new Error(clash + " is already registered for this event.");
        const leaderHasEvent = rows.some(r => eventNorm_(r.event_name) === event && norm_(r.leader_email) === norm_(body.leader_email));
        if (leaderHasEvent) throw new Error("This team leader already has a registration for this event.");
        regs.appendRow([body.registration_id, event, norm_(body.leader_email),
          body.member_1_name, norm_(body.member_1_email), body.member_2_name,
          norm_(body.member_2_email), new Date()]);
      } finally { lock.releaseLock(); }
      return jsonOut({ok: true, message: "Team registered successfully."});
    }

    if (action === "update_team") {
      const event = eventNorm_(body.event_name);
      const leader = norm_(body.leader_email);
      const emails = [leader, body.member_1_email, body.member_2_email].map(norm_);
      lock.waitLock(15000);
      try {
        const rows = registrations_(regs);
        const index = rows.findIndex(r => String(r.registration_id) === String(body.registration_id));
        if (index < 0 || norm_(rows[index].leader_email) !== leader || eventNorm_(rows[index].event_name) !== event) {
          throw new Error("You are not authorized to edit this registration.");
        }
        const clash = conflict_(rows, event, emails, body.registration_id);
        if (clash) throw new Error(clash + " is already registered for this event.");
        const sheetRow = index + 2;
        regs.getRange(sheetRow, 4, 1, 4).setValues([[
          body.member_1_name, norm_(body.member_1_email),
          body.member_2_name, norm_(body.member_2_email)
        ]]);
        regs.getRange(sheetRow, 8).setValue(new Date());
      } finally { lock.releaseLock(); }
      return jsonOut({ok: true, message: "Team details updated."});
    }

    return jsonOut({ok: false, error: "Unknown action."});
  } catch (err) {
    try { if (lock.hasLock()) lock.releaseLock(); } catch (_) {}
    return jsonOut({ok: false, error: err.message || "Unexpected server error."});
  }
}
