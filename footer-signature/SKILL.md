---
name: footer-signature
description: Staff email footer and signature at Favor Church. Set or remove the banner image in the Google Admin append-footer rules (seasonal Christmas, Easter or event banner), keep the confidentiality notice, and handle per-user Gmail signatures, doubled or missing footers and the rules for changing them. Use when Rico says "/footer-signature set <image URL>" or "/footer-signature remove", or when someone asks for a footer, signature or banner change on staff email.
---

# footer-signature

One skill for staff email footers and signatures. Procedures for setting and removing the banner image are verified from the 2026-12-15 Christmas GIF removal.

## Which mechanism

Staff mail gets text and images from two separate mechanisms. Pick the right one first, because they can double each other.

| | Admin "Append footer" rule | Per-user Gmail signature |
|---|---|---|
| Where | Admin console > Apps > Google Workspace > Gmail > Compliance > Append footer | Gmail API `users.settings.sendAs` |
| Scope | Per org unit, inherited by sub-units | One account at a time |
| Applied | In transit, to every sent mail (new, reply, forward; internal and external) | At compose time, in the body |
| Visible in Compose or Sent | No. Only on the delivered copy | Yes |
| Use for | Banners and notices every staff member must carry (seasonal GIF, confidentiality notice) | A person's own name, title and contact layout |

Default to the footer rule for anything org-wide. The Gmail API can set only the new-email default, never the reply/forward default, so a banner placed in personal signatures keeps reappearing as an old banner on replies.

## Inputs

- `set <image URL> [link URL] [alt text]`: put the image above the confidentiality notice.
- `remove`: drop the image, keep the notice.

If the image URL is missing, ask Rico for it or for the file to upload. Images are hosted in the favor.church WordPress uploads (for example `https://favor.church/wp-content/uploads/2026/12/favor-christmas-special-signature-2026-12.gif`), uploaded with wp-cli. Open the URL in a browser first. Use absolute `https` URLs. Append `?v=<timestamp>` when a new file replaces one with the same name so clients refetch it. Keep the old media item until removal is verified.

## Where the footer lives

As of 2026-12-15 the live footer is two enabled rule copies, each applied locally at one org unit, both named "Confidentiality notice" when no banner is set:

| Org unit | Rule id |
|---|---|
| Staff > Manila | `1127f` |
| Staff > Global | `bd7cc` |

Staff > Korea and Staff > Brisbane have no copy. The parent units (Favor Manila, root) show only a disabled disclaimer rule, so a check at the parents misses the live rules. Always look at each Staff child unit. Ids and units change with restructures: re-check live and edit whatever enabled footer rules apply to the Staff units now.

- Rules cannot be moved between org units and the editor has no org unit picker. To change scope, create a new rule on the target unit and disable (not delete) the old one.
- A rule on a parent cascades to every child. The same rule on a child too gives a doubled footer. After any change, audit every unit and confirm exactly one enabled footer rule applies per staff unit.
- Admin changes take minutes to an hour. A footer rule does not touch mail already sent.

## Who is covered

As of the 2026-12-02 restructure (verify in the Admin console):

- **Favor Manila** and sub-units (**Require 2FA**, **Staff > Manila**, **Staff > Global**): Manila staff: about 46 mnlstaff accounts, about 59 users counting Require 2FA members.
- **Root (Favor Church Global)**: bots, system and a few legacy accounts. No footer unless a rule is set there.
- Not covered: Brisbane, Korea, favorcare.org, shared and system accounts, Non-Staff accounts.
- Moving a person between org units changes whether they get the footer. Moving into Require 2FA also enforces 2-step verification and can lock out unenrolled users.

## Rules

1. **Rico's go.** Get his go and the end condition (a date, or "until told"). A change to the all-staff footer needs his go for the specific image or removal in this session before anything is saved. Replacing a person's signature needs sign-off per person. No announcement to staff unless Rico asks.
2. **Browser.** Use ego-browser on Rico's signed-in session (rico@favor.church). If Admin asks for a password or passkey, never type it. Stop and ask.
3. **Back up first.** For each rule save the full HTML from source view and a before screenshot to `.scratch/footer-signature-<date>/` in the working repo, never bare `/tmp`. Add after screenshots. For signatures, save each user's current signature HTML with a timestamp.
4. **Edit only the image paragraph.** Leave the confidentiality notice paragraph byte for byte as it was.
5. **Name the rollback before saving**: paste the backed-up HTML back and restore the old rule name (see Rollback).
6. **Image gotchas.** The editor rejects `innerHTML` (Trusted Types). An `<img>` created by script saved with `src="http://undefined"`. Insert the image through the editor's own image dialog, paste the HTML in source view (a synthetic paste event also works), or set `img.src` on the existing element inside the open editor. After saving, reopen the rule and read the HTML back to check the saved `src`.

## Steps: set

1. Re-check live: list the enabled footer rules per Staff unit, and note whether each has the notice only or an old banner to replace.
2. Back up each rule (rule 3).
3. In each rule add the image paragraph above the notice, or replace the old image's `src`:

```html
<p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:17pt"><span style="font-size:7.5pt;font-family:Arial,sans-serif;color:rgb(170,170,170);background-color:transparent;vertical-align:baseline"><span style="background-color:transparent;font-size:7.5pt"><img src="IMAGE_URL"></span><br></span></p>
```

   With a link URL, wrap the `<img>` in `<a href="LINK_URL">`. With alt text, add `alt="..."`.
4. Rename each rule `<Season or event> banner + confidentiality notice` (for example "Christmas banner + confidentiality notice"). Keep the notice in the same rule or a separate one, never twice.
5. Save. Reopen each rule and confirm it persisted, is still **Enabled**, the image `src` is the real URL and the notice text is unchanged.

## Steps: remove

1. Re-check live. Also audit for the banner in personal signatures: sample signatures through the Gmail API for the image URL. It can live in the footer, in signatures, or both, and older briefs can be stale.
2. Back up each rule (and each signature you will touch).
3. Delete only the image paragraph in each rule. Keep the notice unless Rico says otherwise.
4. Rename each rule exactly `Confidentiality notice`.
5. Save and reopen to verify as above. If the banner is in personal signatures, strip it per person with the strip script in dry-run first, and only with per-person sign-off.

## Verify

The only proof is a delivered copy in an outside inbox. Ask Rico to send a test from rico@favor.church to his personal Gmail (or send one from a covered account to `app@favor.church` as an extra check, never as the only one), and read the delivered copy in that inbox, never the sender's Sent folder. Confirm the banner appears once (set) or not at all (remove) and the notice appears once. A banner in both a footer rule and a personal signature, or two enabled rules, shows twice. Recheck about every ten minutes for up to an hour before calling it a failure. Report PASS or FAIL with before and after screenshots and the backup path. Afterwards delete only the test message you sent, from both mailboxes. Leave the hosted image in the media library until verified.

## Rollback

Paste the backed-up HTML into each rule's source view, restore the old name, save, reopen to verify. If scope was changed by creating a new rule and disabling the old one, re-enable the old rule and disable the new one. Otherwise rules are edited in place and nothing needs re-enabling. For signatures, write back the saved signature HTML.

## Per-user signature (Gmail API)

Only for a person's own signature or when a banner must be stripped from signatures.

- Write `users.settings.sendAs.signature` through the domain-wide-delegation service account `email-signature-updater@favor-email-signatures` (scope `gmail.settings.basic`). Its key is at `~/.config/favor-email-signatures/sa-key.json`. Never read, print or copy the key. Pass its path to the script only.
- Each write creates or updates a signature named "My signature" and sets only "For new emails use". "On reply/forward use" is never changed and no API can change it. Reading back returns whatever the new-email default points to.
- An already open Gmail tab keeps the old defaults until a full reload. Saving General settings from a stale tab can write the old defaults back.
- A signature is limited to 10,000 characters. Inline base64 images exceed it, so host images and link them.
- Past runs used Node scripts (apply, strip, backup) in the rico-mode repo under `.scratch/em-sig/`, not in this repo. An Apps Script inserter (sheet-bound, reads `GIF_URL` from a Settings tab) was tested on one account only: treat it as a prototype.

## Outcome log

- 2026-12-15, Christmas GIF removal: an earlier check said it was already gone, but it had only looked at the parent units, which show a disabled disclaimer. The live banner was in the Staff > Manila (`1127f`) and Staff > Global (`bd7cc`) rules. The image paragraph was removed, the notice kept, both rules renamed "Confidentiality notice", and the saves verified by reopening. Delivered proof came from a test Rico sent to his personal Gmail. The hosted GIF stays in the favor.church media library.
