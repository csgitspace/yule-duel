# Roy-Hart Yule Duel

A Christmas card game for Roy-Hart staff. Players build an Elf, Reindeer, or Snowman card with their own face, then duel coworkers rock-paper-scissors style.

- `index.html`: the card builder, hosted on GitHub Pages.
- `apps-script/`: the backend, an Apps Script project bound to the game Google Sheet.

Staff names, emails, photos, and tokens live only in the Sheet and a restricted Drive folder. Do not commit them here.

## Setup

1. Create a Google Sheet. Open **Extensions > Apps Script** and paste in `apps-script/Code.gs`. In Project Settings, turn on "Show appsscript.json" and replace it with `apps-script/appsscript.json`.
2. Reload the Sheet and run **Yule Duel > 1. Set up sheet**. This creates the tabs and the private "Yule Duel Cards" Drive folder.
3. In Apps Script, **Deploy > New deployment > Web app**, execute as **Me**, access **Anyone**. Copy the `/exec` URL.
4. Put that URL in `API_URL` near the top of the script in `index.html` and push.
5. On the Config tab, fill in `builder url` (the GitHub Pages URL) and `course link`.
6. Add staff to the Players tab (email and name only), then run **2. Create tokens**.
7. Run **3. Send test invite to me**, build a card from your own link, and confirm the row fills in and the image lands in the Drive folder.
8. Run **4. Send invites**. Rows that already have an "invited at" time are skipped, so you can add staff later and run it again.

Only staff who submit a card are in the game. Resubmitting before the deadline replaces the card.

After editing `Code.gs`, redeploy to the same deployment so the `/exec` URL stays the same: `clasp push` then `clasp create-deployment -i <deployment ID>` (or **Deploy > Manage deployments > Edit > New version**). `.clasp.json` is gitignored.
