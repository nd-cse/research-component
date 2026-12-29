# Qualifier research component: advisor confirmation

A Google Apps Script web page where Computer Science and Engineering Ph.D. advisors at Notre Dame
confirm whether their students passed the research component of the qualifier.

Open it at https://nd-cse.github.io/research-component/ (Notre Dame sign-in).

In Chrome and Edge the address stays as it is: the page is shown inside the short link. Safari, Firefox,
iPhones, iPads and anyone not yet signed in are sent on to the web app's own address. The web app can be
framed only when asked with `?embed=1`, and then shows nothing unless `nd-cse.github.io` answers it.

## Who sees what

| Signed in as | Sees | Can do |
|---|---|---|
| A student's main advisor | Their students not yet passed whose deadline (end of the third semester) is this term or past | Answer Yes or No |
| The DGS | All such students, and any reported as not passed (read-only) | Preview an advisor's view with `?as=NetID@nd.edu` |
| Anyone else at Notre Dame | No student records | Nothing |
| Anyone outside Notre Dame | The sign-in page | Nothing |

- **Yes** needs the kind of evidence and a short description. It ticks "Research Component Passed?" in the
  student list, adds a note to that cell and a row to `Responses`.
- **No** adds a note and a row, leaves the box unticked and emails the DGS with the advisor in cc.
- One decision per student. To reopen one, delete its row on `Responses` (after a Yes, also untick the box).

## Files

| File | What it is |
|---|---|
| `apps-script/Code.gs` | Server: who sees what, saving decisions, the email |
| `apps-script/Index.html` | The page |
| `apps-script/SignIn.html` | Shown to accounts outside nd.edu |
| `index.html`, `go.js`, `embed.css` | The short link |

## Setting it up

1. Create a Google Sheet that only the DGS can open, with these tabs:
   - `Settings`: key in column A, value in column B. Keys: `student_list_id` (ID of the student list
     spreadsheet), `student_tab` (blank means the newest `PhD <term>` tab), `dgs_email`, `dgs_name`,
     `page_url`.
   - `Advisor emails`: a header row, then advisor last name, full name, Notre Dame email(s).
   - `Responses`: the script creates it if it is missing.
2. In that sheet, open Extensions → Apps Script and add `Code.gs`, `Index.html` and `SignIn.html` under
   the same names.
3. Deploy → New deployment → Web app. Execute as **Me**. Who has access **Anyone within University of
   Notre Dame**.
4. Put the web app's `https://script.google.com/a/macros/nd.edu/...` address in `page_url` and in
   `index.html` here.
5. After a code change: Deploy → Manage deployments → edit → New version. The address stays the same.

`Code.gs` falls back to the current DGS's name and address if `Settings` has none, so a new DGS sets
`dgs_email` and `dgs_name`.

## The student list

A tab named like `PhD Fall 2026` with these column headers: `Email Address`, `First Name`, `Last Name`,
`Current Classification Grad` (for example `Graduate- PhD Yr2 Sem1`), `Advisor Last Name`,
`Research Component Passed?` (checkboxes). A second advisor column is ignored.

## Privacy

This repository holds code only: no student records and no spreadsheet IDs. Never commit real student
data, in test files either. Records stay in Google Sheets, and the page saves nothing in the browser.
