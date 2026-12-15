---
name: footer-update
description: Set or remove the banner image in the Favor Church staff email footer (Google Admin append-footer rules). Use when Rico says "/footer-update set <image URL>" or "/footer-update remove", or asks to put on, swap or take off a seasonal banner (Christmas, Easter, event) on staff email. Keeps the confidentiality notice. For background and other footer or signature problems see email-footers.
---

# footer-update

Sets or removes the banner image in the staff email footer. This is the procedure that worked on 2026-12-15 (Christmas GIF removed). Mechanism background lives in `email-footers`.

## Inputs

- `set <image URL> [link URL] [alt text]`: put the image above the confidentiality notice. Link and alt text are optional.
- `remove`: drop the image, keep the notice.

If the image URL is missing, ask Rico for it or for the file to upload. Images are hosted in the favor.church WordPress uploads (for example `https://favor.church/wp-content/uploads/2026/12/favor-christmas-special-signature-2026-12.gif`). Open the URL in a browser before using it. Use absolute `https` URLs. Append `?v=<timestamp>` when a new file replaces one with the same name.

## Where the footer lives

Google Admin > Apps > Google Workspace > Gmail > Compliance > **Append footer**. As of 2026-12-15 there are two rule copies, each applied locally at one org unit:

| Org unit | Rule id |
|---|---|
| Staff > Manila | `1127f` |
| Staff > Global | `bd7cc` |

Staff > Korea and Staff > Brisbane have no copy of their own. Parent units (Favor Manila, root) show only a disabled disclaimer rule. That disabled rule is why a check at the parent misses the live ones, so always look at each Staff child unit. These ids and units may have changed: re-check them live first, and edit whatever enabled footer rules actually apply to the Staff units now.

## Rules

1. **Rico's go.** This changes the footer of all staff mail. Get his go for the specific image or removal in this session before saving anything.
2. **Browser.** Use ego-browser on Rico's signed-in session (rico@favor.church). Admin may ask for his password again. Never type it. Stop and ask.
3. **Back up first.** For each rule, save the full HTML from source view and a before screenshot to `.scratch/footer-update-<date>/` in the working repo, never bare `/tmp`. Add after screenshots too.
4. **Edit only the image paragraph.** Leave the confidentiality notice paragraph byte for byte as it was.
5. **Image gotcha.** An `<img>` created by script inside the footer editor saved with `src="http://undefined"`. Insert the image through the editor's own image dialog, or paste the HTML in source view. After saving, reopen the rule and read the HTML back to verify the saved `src`.
6. **Name the rollback before saving**: paste the backed-up HTML back and restore the old rule name.

## Steps: set

1. Re-check live: list the enabled footer rules per Staff unit. Confirm each currently has the notice only, or an old banner to replace.
2. Back up each rule (rule 3).
3. In each rule, add the image paragraph above the notice (or replace the old image's `src`). Template:

```html
<p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:17pt"><span style="font-size:7.5pt;font-family:Arial,sans-serif;color:rgb(170,170,170);background-color:transparent;vertical-align:baseline"><span style="background-color:transparent;font-size:7.5pt"><img src="IMAGE_URL"></span><br></span></p>
```

   If a link URL was given, wrap the `<img>` in `<a href="LINK_URL">`. If alt text was given, add `alt="..."`.
4. Rename each rule `<Season or event> banner + confidentiality notice` (for example "Christmas banner + confidentiality notice").
5. Save. Reopen each rule and confirm: it persisted, it is still **Enabled**, the image `src` is the real URL, and the notice text is unchanged.

## Steps: remove

1. Re-check live, as above.
2. Back up each rule.
3. Delete only the image paragraph in each rule. Keep the notice.
4. Rename each rule exactly `Confidentiality notice`.
5. Save and reopen to verify, as above.

## Verify

The only proof is a delivered copy in an outside inbox. Ask Rico to send a test from rico@favor.church to his personal Gmail, then read that copy (the delivered one, never the Sent copy, and never a single internal check). Confirm the banner is present once (set) or absent (remove), and the notice is present once. Admin changes take minutes to an hour, so recheck about every ten minutes for up to an hour before calling it a failure. Report PASS or FAIL with before and after screenshots and the backup path. Leave the hosted image in the media library until verified.

## Rollback

Paste the backed-up HTML into each rule's source view, restore the old name, save, reopen to verify. Rules are edited in place, so nothing needs to be re-enabled.

## Not covered

Per-user Gmail signatures (see `email-footers`) and units without a footer rule (Korea, Brisbane, favorcare.org, shared accounts). If the banner also sits in personal signatures, it will show twice. Use the removal checklist in `email-footers`.
