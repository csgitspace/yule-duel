# Roy-Hart Yule Duel

A Christmas card game for Roy-Hart staff. Players build an Elf, Reindeer, or Snowman card with their own face, then duel coworkers rock-paper-scissors style.

- `index.html`: the card builder, hosted on GitHub Pages.
- `play.html`: the game screen (lineups, scouting, collection, leaderboard, results replay). Players open it with the same personal `?t=TOKEN` link as the builder.
- `apps-script/`: the backend, an Apps Script project bound to the game Google Sheet. `Engine.gs` holds the game rules with no Google calls; `Game.gs` moves data between the Sheet and the engine; `Code.gs` has the menu, the web endpoint, card submission, and invites.
- `test/`: runs the real backend under Node with stand-ins for Google services. `node test/sim.js` plays full simulated weeks and checks the rules; `node test/server.js` serves `play.html` against a fake game for UI testing.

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

## Game week

1. After the card deadline, run **Yule Duel > 5. Deal cards and open Day 1**. It deals 15 cards to each player and pairs Day 1 duels. It also installs a check that runs every 5 minutes and plays each day once its 10:00 AM lock passes.
2. Players open `play.html?t=TOKEN` to set lineups, scout opponents, and watch results.
3. **Game admin** menu:
   - **Play current day now**: plays the day early (testing or emergencies).
   - **Re-run last played day**: restores cards from the snapshot taken before that day and plays it again with the same lineups. Players see the new results as a replay.
   - **Remove a player**: drops them from the game and leaderboard. Anyone due to face them today faces Santa instead.
   - **Refresh card art cache**: after fixing a card. To let a player resubmit after the deadline, add their email to `late submit` on the Config tab.

Emails (all in the Christmas template, all ending with the course callout; preview any of them under **Email previews (to me)**):
- **Invite** (menu 4): every imported staff member.
- **Rules** (menu 6, after the deal): each player's hand, the rules, and the schedule.
- **Daily reminder** (automatic, `reminder time` on each game day): yesterday's results, card count and rank, and lineup status. Turn off with `reminders` = `off`.
- **Winner** (menu 7, after the last day): champion, top 10, and each player's finish.

Rules and winner emails go to active players only, once each; a run cut short by the time or mail limit can be run again to finish.

Config: `start date` is Day 1 (each later day locks 24 hours after the one before), plus `days`, `lock time`, `floor`, and `hand per suit`.

After editing `Code.gs`, redeploy to the same deployment so the `/exec` URL stays the same: `clasp push` then `clasp create-deployment -i <deployment ID>` (or **Deploy > Manage deployments > Edit > New version**). `.clasp.json` is gitignored.

## Live test copy

`test/live.js` plays a full week against a separate "Yule Duel TEST" Sheet and deployment with fake players, through the real Google APIs. `test/live/build.sh <folder>` builds that project: the real backend plus `test/live/Test.gs`, which adds seed and clock controls behind a test key. Never push `Test.gs` to the real game.
