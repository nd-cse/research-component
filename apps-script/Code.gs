/**
 * CSE Ph.D. Qualifier: research component, advisor confirmation page.
 *
 * Deployed as a web app that runs as the DGS (the script owner), bound to the
 * DGS-only spreadsheet "Research Component Confirmations (DGS)". Only people
 * signed in with an @nd.edu account get the page and its data; anyone else
 * gets the SignIn page.
 *
 * An advisor sees the Ph.D. students they advise (Advisor Last Name in Cari's
 * Student List, matched through the "Advisor emails" tab; Advisor 2 is
 * ignored, so only the main advisor decides) whose research component is
 * still pending (the "Research Component Passed?" box is unticked), and
 * records Yes (passed, with a short description of the evidence) or No (not
 * passed; the DGS forms a committee for a remediation plan).
 *
 * Yes: ticks "Research Component Passed?" for the student in Cari's Student
 * List, puts a note on that cell, and adds a row to Responses.
 * No: adds a row to Responses, puts a note on the cell (box stays unticked)
 * and emails the DGS with the advisor in cc.
 *
 * The DGS also sees every pending student (read-only) and can add
 * ?as=<email> to the link to preview what that person sees (read-only).
 */

var CFG = {
  name: 'Qualifier research component: advisor confirmation',
  tz: 'America/Indiana/Indianapolis',
  dgsDefault: 'tjung@nd.edu',
  maxEvidence: 2000,
  maxComment: 2000,
  minEvidence: 10,
  evidenceTypes: [
    'First author or major contributing author on a workshop, conference, or journal submission',
    'Research survey written by the student',
    'Other evidence of research capability'
  ],
  header: {
    email: 'Email Address', first: 'First Name', last: 'Last Name',
    cls: 'Current Classification Grad', adv1: 'Advisor Last Name',
    research: 'Research Component Passed?'
  },
  responseCols: ['Time', 'Advisor email', 'Advisor', 'Student', 'Student email', 'Decision',
    'Evidence type', 'Evidence', 'Comments to DGS', 'Student list updated'],
  passLabel: 'Passed',
  failLabel: 'Not passed (committee needed)'
};

/* ---------- Web app entry points ---------- */

function doGet(e) {
  var params = (e && e.parameter) || {};
  // ?embed=1 comes from the short link, which shows this page inside nd-cse.github.io.
  var embedded = params.embed === '1';
  var email = currentEmail_();
  if (!isNd_(email)) {
    var s = HtmlService.createTemplateFromFile('SignIn');
    s.pageUrl = pageUrl_();
    s.retried = params.signin === '1';
    s.embedded = embedded;
    return framing_(s.evaluate().setTitle(CFG.name)
      .addMetaTag('viewport', 'width=device-width, initial-scale=1'), embedded);
  }
  var state = buildState_(email, params.as);
  var t = HtmlService.createTemplateFromFile('Index');
  t.boot = jsonForHtml_(state);
  t.embedded = embedded;
  return framing_(t.evaluate().setTitle(CFG.name)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1'), embedded);
}

// Only the short link's request may be framed; the page's own address stays unframeable.
function framing_(output, embedded) {
  if (embedded) output.setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  return output;
}

function getState(asEmail) {
  var email = currentEmail_();
  if (!isNd_(email)) throw new Error('Please sign in with your Notre Dame (@nd.edu) account.');
  return buildState_(email, asEmail);
}

/**
 * input: {studentEmail, decision: 'pass'|'fail', evidenceType, evidence, comments}
 */
function submitDecision(input) {
  input = input || {};
  var email = currentEmail_();
  if (!isNd_(email)) throw new Error('Please sign in with your Notre Dame (@nd.edu) account.');
  var decision = String(input.decision || '');
  if (decision !== 'pass' && decision !== 'fail') throw new Error('Choose Yes or No first.');
  var studentEmail = String(input.studentEmail || '').trim().toLowerCase();
  var evidenceType = '';
  var evidence = '';
  var comments = clean_(input.comments, CFG.maxComment, 'Your comments');
  if (decision === 'pass') {
    evidenceType = String(input.evidenceType || '');
    if (CFG.evidenceTypes.indexOf(evidenceType) < 0) throw new Error('Choose the kind of evidence.');
    evidence = clean_(input.evidence, CFG.maxEvidence, 'The evidence');
    if (evidence.length < CFG.minEvidence) {
      throw new Error('Describe the evidence in a few words (for example, the paper title and venue).');
    }
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var result;
  try {
    var settings = getSettings_();
    var advisors = readAdvisors_();
    var me = advisorKeysFor_(email, advisors);
    var list = readStudentList_(settings);
    var responses = readResponses_();
    var stu = null;
    for (var i = 0; i < list.students.length; i++) {
      if (list.students[i].email === studentEmail) { stu = list.students[i]; break; }
    }
    if (!stu) throw new Error('That student is no longer on the student list. Please reload the page.');
    if (!isAdvisedBy_(stu, me.keys)) throw new Error('Only the student\'s advisor can record this decision.');
    var status = statusOf_(stu, responses);
    if (status.state !== 'pending') {
      throw new Error('A decision for ' + stu.name + ' is already recorded. Please reload the page.');
    }

    var now = new Date();
    var when = Utilities.formatDate(now, CFG.tz, 'MMM d, yyyy h:mm a');
    var who = me.name || email;
    var cell = list.sheet.getRange(stu.row, list.col.research + 1);
    var updated = 'No';
    if (decision === 'pass') {
      cell.setValue(true);
      cell.setNote('Research component passed. Confirmed by ' + who + ' (' + email + ') on ' + when +
        ' through the advisor page.\nEvidence (' + shortType_(evidenceType) + '): ' + evidence);
      updated = 'Yes (box ticked)';
    } else {
      cell.setNote('Advisor reported NOT passed: ' + who + ' (' + email + ') on ' + when +
        '. DGS to form a committee for a remediation plan.' + (comments ? '\nComments: ' + comments : ''));
      updated = 'Note only (box left unticked)';
    }
    SpreadsheetApp.flush();
    appendResponse_([now, email, who, stu.name, stu.email,
      decision === 'pass' ? CFG.passLabel : CFG.failLabel,
      decision === 'pass' ? evidenceType : '', evidence, comments, updated]);

    if (decision === 'fail') {
      notifyFail_(settings, { advisorEmail: email, advisorName: who, student: stu, comments: comments, when: when });
    }
    result = { ok: true, message: decision === 'pass'
      ? 'Recorded: ' + stu.name + ' passed the research component. Thank you.'
      : 'Recorded: ' + stu.name + ' did not pass the research component. The DGS has been notified and will form a committee.' };
  } finally {
    lock.releaseLock();
  }
  result.state = buildState_(email, '');
  return result;
}

/* ---------- State for the page ---------- */

function buildState_(email, asEmail) {
  var settings = getSettings_();
  var dgs = (settings.dgs_email || CFG.dgsDefault).toLowerCase();
  var isDgs = email === dgs;
  var preview = '';
  if (isDgs && asEmail) {
    preview = String(asEmail).trim().toLowerCase();
    if (!isNd_(preview)) preview = '';
  }
  var viewerEmail = preview || email;
  var advisors = readAdvisors_();
  var me = advisorKeysFor_(viewerEmail, advisors);
  var list = readStudentList_(settings);
  var responses = readResponses_();
  var cur = currentTerm_(new Date());

  var mine = [];
  var recorded = [];
  var all = [];
  list.students.forEach(function (stu) {
    var st = statusOf_(stu, responses);
    var view = studentView_(stu, list.refTerm, cur, advisors);
    view.state = st.state;
    if (st.response) view.response = responseView_(st.response);
    var isMine = isAdvisedBy_(stu, me.keys);
    // Only students whose deadline (end of semester 3) is this term or already past.
    var dueNow = view.dueIndex <= cur;
    if (isMine && st.state === 'pending' && dueNow) mine.push(view);
    if (isMine && st.response) recorded.push(view);
    if (isDgs && !preview && st.state !== 'passed' && (dueNow || st.state === 'failed')) all.push(view);
  });
  var byDue = function (a, b) { return (a.dueIndex - b.dueIndex) || a.last.localeCompare(b.last) || a.name.localeCompare(b.name); };
  mine.sort(byDue);
  all.sort(byDue);
  recorded.sort(function (a, b) { return (b.response.ts || 0) - (a.response.ts || 0); });

  var out = {
    title: CFG.name,
    viewer: { email: viewerEmail, name: me.name, signedInAs: email, isDgs: isDgs && !preview, preview: preview,
      advisorKeys: me.keys },
    tab: list.tabName,
    currentTerm: termName_(cur),
    students: mine,
    recorded: recorded,
    evidenceTypes: CFG.evidenceTypes,
    limits: { evidence: CFG.maxEvidence, comment: CFG.maxComment, minEvidence: CFG.minEvidence },
    dgsName: settings.dgs_name || 'Taeho Jung'
  };
  if (isDgs && !preview) {
    out.all = all;
    out.unmatchedAdvisors = unmatchedAdvisors_(list.students, advisors);
  }
  return out;
}

function studentView_(stu, refTerm, cur, advisors) {
  var sem = stu.semester;
  var v = { name: stu.name, last: stu.last, email: stu.email, classification: stu.classification,
    advisors: stu.advisorKeys.map(function (k) { return advisors.names[k.toLowerCase()] || k; }),
    semesterNow: null, due: '', dueTag: '', dueIndex: 1e9 };
  if (sem) {
    var curSem = sem + (cur - refTerm);
    v.semesterNow = curSem;
    var dueTerm = refTerm + (3 - sem);
    v.dueIndex = dueTerm;
    v.due = 'End of ' + termName_(dueTerm);
    v.dueTag = dueTerm < cur ? 'overdue' : (dueTerm === cur ? 'this term' : (dueTerm === cur + 1 ? 'next term' : ''));
  }
  return v;
}

function responseView_(r) {
  return { decision: r.decision, when: r.whenText, ts: r.ts, by: r.advisorName || r.advisorEmail,
    evidenceType: r.evidenceType ? shortType_(r.evidenceType) : '', evidence: r.evidence, comments: r.comments };
}

function statusOf_(stu, responses) {
  var last = null;
  for (var i = 0; i < responses.length; i++) {
    if (responses[i].studentEmail === stu.email) last = responses[i];
  }
  if (stu.researchPassed) {
    return { state: 'passed', response: last && last.decision === CFG.passLabel ? last : null };
  }
  if (last && last.decision === CFG.failLabel) return { state: 'failed', response: last };
  return { state: 'pending', response: null };
}

function unmatchedAdvisors_(students, advisors) {
  var seen = {};
  students.forEach(function (s) {
    if (s.researchPassed) return;
    s.advisorKeys.forEach(function (k) {
      if (!advisors.emailsByKey[k.toLowerCase()]) seen[k] = (seen[k] || 0) + 1;
    });
  });
  return Object.keys(seen).sort().map(function (k) { return { advisor: k, students: seen[k] }; });
}

/* ---------- Reading the sheets ---------- */

function getSettings_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Settings');
  var out = {};
  if (!sh) return out;
  var vals = sh.getDataRange().getValues();
  for (var i = 0; i < vals.length; i++) {
    var k = String(vals[i][0] || '').trim();
    if (k) out[k] = String(vals[i][1] == null ? '' : vals[i][1]).trim();
  }
  return out;
}

function readAdvisors_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Advisor emails');
  var res = { emailsByKey: {}, keysByEmail: {}, names: {} };
  if (!sh) return res;
  var vals = sh.getDataRange().getValues();
  for (var i = 1; i < vals.length; i++) {
    var key = String(vals[i][0] || '').trim();
    if (!key) continue;
    var lk = key.toLowerCase();
    var name = String(vals[i][1] || '').trim();
    if (name) res.names[lk] = name;
    String(vals[i][2] || '').split(/[,;\s]+/).forEach(function (em) {
      em = em.trim().toLowerCase();
      if (!em) return;
      (res.emailsByKey[lk] = res.emailsByKey[lk] || []).push(em);
      (res.keysByEmail[em] = res.keysByEmail[em] || []).push(lk);
    });
  }
  return res;
}

function advisorKeysFor_(email, advisors) {
  var keys = advisors.keysByEmail[String(email || '').toLowerCase()] || [];
  var name = keys.length ? (advisors.names[keys[0]] || '') : '';
  return { keys: keys, name: name };
}

function isAdvisedBy_(stu, keys) {
  if (!keys || !keys.length) return false;
  for (var i = 0; i < stu.advisorKeys.length; i++) {
    if (keys.indexOf(stu.advisorKeys[i].toLowerCase()) >= 0) return true;
  }
  return false;
}

function readStudentList_(settings) {
  var id = settings.student_list_id;
  if (!id) throw new Error('The Settings tab has no student_list_id.');
  var ss = SpreadsheetApp.openById(id);
  var sheet = null;
  var tabName = settings.student_tab || '';
  if (tabName) {
    sheet = ss.getSheetByName(tabName);
  } else {
    var best = -1;
    ss.getSheets().forEach(function (sh) {
      var t = parseTabTerm_(sh.getName());
      if (t !== null && t > best) { best = t; sheet = sh; }
    });
  }
  if (!sheet) throw new Error('Could not find the Ph.D. tab in the student list.');
  tabName = sheet.getName();
  var refTerm = parseTabTerm_(tabName);
  if (refTerm === null) throw new Error('The Ph.D. tab name must look like "PhD Fall 2026".');
  var vals = sheet.getDataRange().getValues();
  var head = vals[0].map(function (h) { return String(h || '').trim(); });
  var col = {};
  var H = CFG.header;
  ['email', 'first', 'last', 'cls', 'adv1', 'research'].forEach(function (k) {
    col[k] = head.indexOf(H[k]);
    if (col[k] < 0) throw new Error('The student list is missing the column "' + H[k] + '".');
  });
  var students = [];
  for (var r = 1; r < vals.length; r++) {
    var row = vals[r];
    var em = String(row[col.email] || '').trim().toLowerCase();
    if (!em) continue;
    var first = String(row[col.first] || '').trim();
    var last = String(row[col.last] || '').trim();
    var keys = [];
    var a = String(row[col.adv1] || '').trim();
    if (a) keys.push(a);
    var rc = row[col.research];
    students.push({
      row: r + 1, email: em, first: first, last: last, name: (first + ' ' + last).trim(),
      classification: String(row[col.cls] || '').trim(),
      semester: semesterOf_(row[col.cls]),
      advisorKeys: keys,
      researchPassed: rc === true || String(rc).toUpperCase() === 'TRUE'
    });
  }
  return { sheet: sheet, tabName: tabName, refTerm: refTerm, col: col, students: students };
}

function readResponses_() {
  var sh = responsesSheet_();
  var vals = sh.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < vals.length; i++) {
    var v = vals[i];
    if (!v[4]) continue;
    var t = v[0] instanceof Date ? v[0] : (v[0] ? new Date(v[0]) : null);
    out.push({
      ts: t && !isNaN(t) ? t.getTime() : 0,
      whenText: t && !isNaN(t) ? Utilities.formatDate(t, CFG.tz, 'MMM d, yyyy') : String(v[0] || ''),
      advisorEmail: String(v[1] || ''), advisorName: String(v[2] || ''),
      student: String(v[3] || ''), studentEmail: String(v[4] || '').trim().toLowerCase(),
      decision: String(v[5] || ''), evidenceType: String(v[6] || ''), evidence: String(v[7] || ''),
      comments: String(v[8] || '')
    });
  }
  return out;
}

function responsesSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('Responses');
  if (!sh) {
    sh = ss.insertSheet('Responses');
    sh.getRange(1, 1, 1, CFG.responseCols.length).setValues([CFG.responseCols]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function appendResponse_(row) {
  var sh = responsesSheet_();
  var safe = row.map(function (v) { return typeof v === 'string' ? txt_(v) : v; });
  sh.appendRow(safe);
}

/* ---------- Email ---------- */

function notifyFail_(settings, info) {
  var dgs = settings.dgs_email || CFG.dgsDefault;
  var stu = info.student;
  var body = [
    info.advisorName + ' (' + info.advisorEmail + ') reported on ' + info.when +
      ' that ' + stu.name + ' (' + stu.email + ') did not pass the research component of the Ph.D. qualifier.',
    '',
    'Comments to the DGS: ' + (info.comments || 'none'),
    '',
    'Next step (CSE Graduate Handbook): the DGS forms a committee of three faculty members, including the',
    'original advisor if they plan to continue in that role. The committee decides whether a remediation plan is',
    'viable, carries it out, and reaches a final judgment within 6 months.',
    '',
    'Advisor page: ' + pageUrl_()
  ].join('\n');
  var opts = { name: settings.dgs_name || 'Taeho Jung' };
  if (info.advisorEmail.toLowerCase() !== dgs.toLowerCase()) opts.cc = info.advisorEmail;
  MailApp.sendEmail(dgs, 'Research component not passed: ' + stu.name + ' (committee needed)', body, opts);
}

/* ---------- Helpers ---------- */

function currentEmail_() {
  var em = '';
  try { em = Session.getActiveUser().getEmail() || ''; } catch (err) { em = ''; }
  return em.trim().toLowerCase();
}

function isNd_(email) {
  return /^[^@\s]+@nd\.edu$/i.test(String(email || ''));
}

function pageUrl_() {
  var s = getSettings_();
  if (s.page_url) return s.page_url;
  try { return ScriptApp.getService().getUrl(); } catch (err) { return ''; }
}

// Terms are numbered year*2 + (0 Spring, 1 Fall); summers are skipped.
function parseTabTerm_(name) {
  var m = /^PhD\s+(Spring|Fall)\s+(\d{4})\s*$/i.exec(String(name || '').trim());
  if (!m) return null;
  return Number(m[2]) * 2 + (/fall/i.test(m[1]) ? 1 : 0);
}

function termName_(t) {
  return (t % 2 === 1 ? 'Fall ' : 'Spring ') + Math.floor(t / 2);
}

function currentTerm_(d) {
  var y = Number(Utilities.formatDate(d, CFG.tz, 'yyyy'));
  var m = Number(Utilities.formatDate(d, CFG.tz, 'M'));
  return y * 2 + (m >= 7 ? 1 : 0);
}

function semesterOf_(cls) {
  var m = /Yr\s*(\d+)\s*Sem\s*(\d)/i.exec(String(cls || ''));
  return m ? 2 * (Number(m[1]) - 1) + Number(m[2]) : null;
}

function shortType_(t) {
  if (t === CFG.evidenceTypes[0]) return 'author on a submission';
  if (t === CFG.evidenceTypes[1]) return 'research survey';
  return 'other';
}

function clean_(v, max, label) {
  var s = String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim();
  if (s.length > max) throw new Error(label + ' is too long (up to ' + max + ' characters).');
  return s;
}

// Keep user text as text in the sheet (no formulas).
function txt_(s) {
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function jsonForHtml_(obj) {
  var lt = String.fromCharCode(92) + 'u003c';
  var gt = String.fromCharCode(92) + 'u003e';
  var amp = String.fromCharCode(92) + 'u0026';
  return JSON.stringify(obj).replace(/</g, lt).replace(/>/g, gt).replace(/&/g, amp);
}

/* For node tests */
if (typeof module !== 'undefined') {
  module.exports = { doGet: doGet, getState: getState, submitDecision: submitDecision, buildState_: buildState_,
    parseTabTerm_: parseTabTerm_, termName_: termName_, semesterOf_: semesterOf_, currentTerm_: currentTerm_, CFG: CFG };
}
