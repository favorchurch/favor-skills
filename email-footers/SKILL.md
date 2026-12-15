---
name: email-footers
description: How to add, change or remove a Favor Church staff email footer or signature, such as a seasonal banner or the confidentiality notice. For a plain set or remove of the footer image, use footer-update. Use when someone asks for a Christmas or event GIF on staff email, a footer or signature change in Google Workspace or Gmail, doubled or missing footers, or removal of a seasonal banner.
---

# Email footers and signatures

Staff mail at Favor gets text and images from two separate mechanisms. Pick the right one first, because they behave differently and can double each other.

## Which mechanism

| | Admin "Append footer" rule | Per-user Gmail signature |
|---|---|---|
| Where | Admin console > Apps > Google Workspace > Gmail > Compliance > Append footer | Gmail API `users.settings.sendAs` |
| Scope | Per org unit, inherited by sub-units | One account at a time |
| Applied | In transit, to every sent mail (new, reply, forward; internal and external) | At compose time, in the body |
| Visible in Compose or Sent | No. Only on the delivered copy | Yes |
| Use for | Banners and notices every staff member must carry (seasonal GIF, confidentiality notice) | A person's own name, title and contact layout |

To set or remove the footer banner, follow the `footer-update` skill. This skill is the background and the signature side.

Default to the footer rule for anything org-wide. The Gmail API can set only the new-email default, never the reply/forward default, so a banner placed in personal signatures keeps reappearing as an old banner on replies.

### Admin footer rule

- As of 2026-12-15 the live footer is two enabled rule copies, applied locally at **Staff > Manila** (id `1127f`) and **Staff > Global** (id `bd7cc`), both named "Confidentiality notice" when no banner is set. Staff > Korea and Staff > Brisbane have no copy. The parent units (Favor Manila, root) show only a disabled disclaimer rule, so checking the parents misses the live rules. Re-check live, because ids and units change with restructures.
- Rules cannot be moved between org units and the rule editor has no org unit picker. To change scope, create a new rule on the target unit and disable (not delete) the old one.
- A rule on a parent unit cascades to every child. Adding the same rule on a child as well gives a doubled footer. After any change, audit every unit and confirm exactly one enabled footer rule applies per staff unit.
- The editor rejects `innerHTML` (Trusted Types). Insert HTML with a synthetic paste event.
- An `<img>` created by script saved with `src="http://undefined"` and showed broken. Set `img.src` on the existing element inside the open editor, save, reopen and read the HTML back.
- Admin changes can take up to an hour to apply. A footer rule does not touch emails already sent.

### Per-user signature (Gmail API)

- Write `users.settings.sendAs.signature` through the domain-wide-delegation service account `email-signature-updater@favor-email-signatures` (scope `gmail.settings.basic`). Its key is at `~/.config/favor-email-signatures/sa-key.json`. Never read, print or copy the key. Pass its path to the script only.
- Each write creates or updates a signature named "My signature" and sets only "For new emails use" to it. "On reply/forward use" is never changed and no API can change it. Reading the signature back returns whatever the new-email default points to.
- A Gmail tab that is already open keeps the old defaults until a full reload. Saving General settings from a stale tab can write the old defaults back.
- A signature is limited to 10,000 characters. Inline base64 images blow past it, so host images and link them.
- Past runs used Node scripts with the key (apply, strip, backup). They live in the rico-mode repo under `.scratch/em-sig/`, not in this repo. An Apps Script inserter (sheet-bound, reads `GIF_URL` from a Settings tab) exists but was tested on one account only. Treat it as a prototype.

## Org units and who is covered

As of the 2026-12-02 restructure (verify in the Admin console before relying on it):

- **Favor Manila** and sub-units (**Require 2FA**, **Staff > Manila**, **Staff > Global**): Manila staff. The footer rules sit on Staff > Manila and Staff > Global, not on the parent. About 46 mnlstaff accounts, about 59 users counting Require 2FA members.
- **Root (Favor Church Global)**: bots, system and a few legacy accounts. No footer unless a rule is set there.
- Not covered by the Manila footer: Brisbane, Korea, favorcare.org, shared and system accounts, and Non-Staff accounts.
- Moving a person between org units changes whether they get the footer. Moving into Require 2FA also enforces 2-step verification, which can lock out unenrolled users.

## Rules before changing anything

1. **Approval.** A change that touches all staff needs Rico's go. Replacing a person's signature needs sign-off per person. No announcement to staff unless Rico asks for one.
2. **Back up first.** For a footer rule, save the full HTML from source view and a screenshot of the rule settings. For signatures, save each user's current signature HTML with a timestamp. Name the rollback (paste the saved HTML back, restore the old rule name, re-enable the old rule) before you start.
3. **Sign-in.** Use Rico's signed-in browser session. Never type a password. If the console asks for sign-in or a passkey, stop and ask.
4. **Verify on a delivered copy.** Send a test from a covered account to `app@favor.church` and read it in that inbox, never in the sender's Sent folder. Recheck every ten minutes for up to an hour. Afterwards delete only the test message you sent, from both mailboxes.
5. **Check for doubles.** Two enabled rules, or a banner in both a footer and a personal signature, show twice.

## Hosted images

Seasonal GIFs live in the favor.church WordPress media library, uploaded with wp-cli, for example `https://favor.church/wp-content/uploads/2026/12/favor-christmas-special-signature-2026-12.gif`. Append a `?v=<timestamp>` query when a new version replaces one with the same name, so mail clients refetch it. Keep the old media item until the removal is verified. Use absolute `https` URLs.

## Checklist: add a seasonal banner

1. Get Rico's go and the end condition (a date, or "until told").
2. Upload the image to favor.church media. Open the URL in a browser.
3. Audit existing footer rules across all org units. Decide the one unit to put the rule on.
4. Back up the current footer HTML.
5. Edit the existing footer rule, or create the new one on the chosen unit and disable any older copy. Keep the confidentiality notice in the same rule or in a separate one, but never twice.
6. Reopen the saved rule and read the HTML back (check the image `src`).
7. Send a test, verify the delivered copy, check there is exactly one banner and one notice.

## Checklist: remove a seasonal banner

1. Get Rico's go. Confirm whether the confidentiality notice stays. By default it does.
2. Locate every copy. Audit all org units for footer rules and sample personal signatures through the Gmail API for the image URL. The banner can live in one or both places, and older briefs can be stale.
3. Back up each rule's HTML (and each signature you will touch).
4. Edit the rule to drop only the banner and rename it. If the banner is in personal signatures, strip it per person with the strip script in dry-run first, and only with per-person sign-off.
5. Verify a delivered copy: notice present, no banner, no doubles.
6. Leave the hosted image in place until after verification. Report the backup path and rollback.

## Outcome log

- 2026-12-15, Christmas GIF removal: an earlier check reported it already gone, but it had only looked at the parent units, which show a disabled disclaimer. The live banner was in the Staff > Manila (`1127f`) and Staff > Global (`bd7cc`) rules. The image paragraph was removed, the notice kept, both rules renamed "Confidentiality notice", and the saves were verified by reopening. Delivered proof came from a test sent by Rico to his personal Gmail. The hosted GIF remains in the favor.church media library. Procedure: `footer-update`.
