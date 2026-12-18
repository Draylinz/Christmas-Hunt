# Pleasant Hill Christmas Scavenger Hunt: setup

## What's in here
| File | What it is |
|---|---|
| `index.html` | Player page: join a team, upload, live scores, chat, event pop-ups, gallery |
| `host-c041529f.html` | **Your** control page. Keep this link private. |
| `config.js` | **The only file you edit:** title, date, challenges, end-of-game polls, live events |
| `engine.js`, `style.css` | Shared code, music and styling (no need to touch) |
| `firestore.rules`, `storage.rules` | Security rules to paste into Firebase |

## 1. Firebase: reuse the Spooky Hunt project
This site uses the same Firebase project as the Halloween hunt (`spooky-hunt-43fe0`), but every
collection and the upload folder start with `xmas_`, so the Halloween teams, chat and photos are left alone.
The one thing to do is update the rules so the new `xmas_` data is allowed:
1. Firebase console → **Firestore Database → Rules**: replace everything with `firestore.rules` and **Publish**.
2. **Storage → Rules**: replace everything with `storage.rules` and **Publish**.

Both files keep the Halloween rules too, so the Spooky Hunt site keeps working.

## 2. Put it online (GitHub Pages)
1. Create a new repo, e.g. `Christmas-Hunt`. Use **Add file → Upload files** to add every file in this folder.
2. Go to **Settings → Pages → Deploy from branch → main → / (root)** and save.
3. Players: `https://draylinz.github.io/Christmas-Hunt/`
   Host: `https://draylinz.github.io/Christmas-Hunt/host-c041529f.html`

## 3. Before the night
- **Date:** set `eventStart` in `config.js` (e.g. `"2026-12-19T18:00:00-05:00"`) and change `whenLabel`.
  While `eventStart` is empty, the landing page shows "Date & time coming soon" instead of a countdown.
- **Challenges:** `CATEGORIES` is empty for now. There's a copy-and-paste example right above it in `config.js`.
  Until you add some, the game board shows "Challenges coming soon".
- **Polls:** the finale has one poll (Best Video). Once the challenge list exists you can add item polls; there's an example in `config.js`.

## 4. Test run
On the host page, choose **2 minutes (test)** and press Start. Join from your phone as a player.
Afterwards, use **Wipe Everything** (it only wipes the Christmas hunt's data).

## Live events
- Edit the `EVENTS` list in `config.js`. They only fire on their own if `autoEvents` is `true`.
- Event types: `message` (pop-up), `bonus` (timed task; `firstOnly: true` makes it a race), `points` (bonus or penalty), `steal` (moves points).
- From the host page you can also fire any event early, send a custom pop-up, launch an on-the-spot bonus task, or add/remove points for a team.

## Good to know
- Players are anonymous (no logins), so anyone with the player link can join. Share it only with your group.
- Every event, point change and completed item also appears in the group chat as a live feed.
- The soundtrack is generated in the browser: an original lofi arrangement of two public-domain carols
  (Jingle Bells and Deck the Halls), with sleigh bells and vinyl crackle. No audio files needed.
