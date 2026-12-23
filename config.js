/* ================================================================
   PLEASANT HILL CHRISTMAS SCAVENGER HUNT — SETTINGS
   This is the only file you need to edit.
   ================================================================ */

// 1) Firebase project. This reuses the Spooky Hunt project (spooky-hunt-43fe0).
//    The Christmas hunt keeps its data apart from the Halloween data (see dataPrefix below),
//    so the Halloween site, teams and photos are left alone.
const firebaseConfig = {
  apiKey: "AIzaSyDDg8mNauujtXkulbwBuf2oN6ZE_cFx-YA",
  authDomain: "spooky-hunt-43fe0.firebaseapp.com",
  projectId: "spooky-hunt-43fe0",
  storageBucket: "spooky-hunt-43fe0.firebasestorage.app",
  messagingSenderId: "55440420970",
  appId: "1:55440420970:web:d8c2ab6b508da6e5fe1a13"
};

// 2) General settings
const HUNT = {
  title: "Pleasant Hill Christmas Scavenger Hunt",
  heroLines: ["Pleasant Hill", "Christmas Scavenger Hunt"],   // how the big title is split on the landing page
  shortTitle: "Pleasant Hill Christmas Hunt",                  // shown in the top bar during the hunt

  // Every collection and upload folder starts with this, so the Christmas hunt never touches the Halloween data.
  dataPrefix: "xmas_",

  defaultMinutes: 90,       // 1.5 hours (the host page can still pick another length)
  maxFileMB: 200,

  // Landing page (shown before the hunt starts)
  // eventStart: when the countdown counts down to, in Eastern time (-05:00 in winter).
  //   Example: "2026-12-19T18:00:00-05:00" is Friday, Dec 19 at 6:00 PM.
  //   Leave it empty ("") and the countdown is hidden until you know the date.
  eventStart: "2026-12-18T20:00:00-05:00",
  whenLabel: "December 18th, 2026 · 8:00 PM",
  kicker: "This year, the whole neighborhood lights up",
  tagline: "Grab your crew, bundle up, and hunt down the best Christmas lights in the neighborhood.",
  music: true,              // play the lofi Christmas soundtrack on the landing page
  autoEvents: false,        // true = the EVENTS below fire on their own at random times. Off for now; the host can still send pop-ups and bonuses by hand.

  // Live location (every player is asked to share during the hunt; only you see the map)
  location: true,           // ask players to share their location while hunting
  proximityFeet: 5280,      // ding both phones when players from different teams get this close (5280 ft = 1 mile, about 17½ football fields; 0 = off)
  proximityLabel: "a mile", // how that distance is worded on players' phones
  snowball: { pts: 2, seconds: 15, ready: 5, cooldownMinutes: 10 }, // Snowball Fight: two rival players in range → 1-on-1, 5 s get-ready bar, 15 s of tapping, most taps wins pts (0 = off)
  proximityTestStartSeconds: 15, // in a short test round (5 minutes or less) alerts start after this many seconds instead
  proximityStartMinutes: 10 // proximity alerts stay quiet for the first N minutes of the hunt
};

/* 3) CHALLENGES
   Each category is a tab in the game; it opens a grid of squares, one per item, each with its own upload.
   Items: { name, icon, hint, pts, video }  (pts falls back to the category's pts; video: true = needs a video)
   Item ids are key-index (lights-0 is the first light), so add new items at the END of a list once
   the hunt has started, or teams' finds will shift to the wrong square.
*/
const CATEGORIES = [
  { key: "lights", title: "The Lights", short: "Lights", icon: "✨", tagline: "Spot these kinds of lights", pts: 1,
    how: "8 kinds of lights to spot. 1–2 pts each.", items: [
    { name: "All-white classic lights", icon: "🤍" },
    { name: "Multicolored string lights", icon: "🌈" },
    { name: "Icicle lights on a roofline", icon: "🧊" },
    { name: "Lights in bushes or shrubs", icon: "🌿" },
    { name: "Tree trunk wrapped in lights", icon: "🌲", pts: 2 },
    { name: "Blinking or twinkling lights", icon: "💫", hint: "Video so we see it blink", pts: 2, video: true },
    { name: "Lantern or candle", icon: "🕯️", hint: "Lit up, real or fake" },
    { name: "Light-up instrument", icon: "🎺", hint: "Horns, drums, harps… any instrument in lights", pts: 2 }
  ]},
  { key: "yard", title: "Yard & Porch", short: "Yard", icon: "🏡", tagline: "Porches, yards and mailboxes", pts: 2,
    how: "17 yard and porch finds. 1–3 pts each.", items: [
    { name: "Lit wreath on a front door", icon: "🎀", pts: 1 },
    { name: "Candy canes", icon: "🍭", hint: "Path lights or yard decor", pts: 1 },
    { name: "Light-up presents", icon: "🎁", pts: 1 },
    { name: "Mailbox wrapped in lights", icon: "📫" },
    { name: "Joy, Noel or Merry Christmas", icon: "🪧", hint: "Light-up word sign" },
    { name: "Lit star up high", icon: "⭐", hint: "Roof peak or a tall tree" },
    { name: "Santa's sleigh", icon: "🛷" },
    { name: "North Pole sign", icon: "🧭" },
    { name: "Nativity scene", icon: "👶", pts: 3 },
    { name: "Giant inflatable snow globe", icon: "🔮", pts: 3 },
    { name: "Poinsettia or holly berries", icon: "🌺", pts: 1 },
    { name: "Stocking", icon: "🧦", pts: 1 },
    { name: "Gingerbread house", icon: "🏠" },
    { name: "Fake snow", icon: "❄️", hint: "Snow blanket, spray snow or a snow machine" },
    { name: "Giant ornament", icon: "🪩" },
    { name: "Sled or sledding", icon: "🏔️", hint: "A sled, or someone sledding" },
    { name: "Train", icon: "🚂", hint: "Light-up or toy train", pts: 3 }
  ]},
  { key: "characters", title: "Characters", short: "Characters", icon: "🎅", tagline: "Light-up, inflatable or statue all count", pts: 2,
    how: "16 characters to find. Light-up, inflatable or statue all count. 2–3 pts each.", items: [
    { name: "Santa Claus", icon: "🎅" },
    { name: "Snowman", icon: "⛄" },
    { name: "Reindeer", icon: "🦌" },
    { name: "Elf", icon: "🧝" },
    { name: "Gingerbread man", icon: "🍪" },
    { name: "Polar bear", icon: "🐻‍❄️", pts: 3 },
    { name: "Nutcracker or toy soldier", icon: "💂", pts: 3 },
    { name: "The Grinch", icon: "💚", pts: 3 },
    { name: "Christmas flamingo", icon: "🦩", hint: "Dressed up for Christmas", pts: 3 },
    { name: "Christmas gnome", icon: "🧙", hint: "Dressed up for Christmas", pts: 3 },
    { name: "Penguin", icon: "🐧" },
    { name: "Angel", icon: "👼" },
    { name: "Rudolph", icon: "🦌", hint: "Red nose and all" },
    { name: "Disney character", icon: "🏰", hint: "Mickey, Minnie, Olaf… any Disney character" },
    { name: "Mrs. Claus", icon: "🤶", pts: 3 },
    { name: "Abominable Snowman", icon: "👣", hint: "Bumble, the big white snow monster", pts: 3 }
  ]},
  { key: "wild", title: "Wildcards", short: "Wildcards", icon: "🃏", tagline: "Team challenges for big points", pts: 3,
    how: "9 team challenges worth 2–4 pts each.", items: [
    { name: "Team selfie at a gas pump", icon: "⛽", hint: "Whole team in the shot" },
    { name: "Christmas movie quote", icon: "🎬", hint: "Your favorite line", video: true },
    { name: "Social post with #phmbSH2026", icon: "📱", hint: "Upload a screenshot", pts: 4 },
    { name: "Photo of a rival team", icon: "📸", hint: "Catch another team in the shot", pts: 2 },
    { name: "High-five a snowman", icon: "🙌", hint: "Film the high five", pts: 2, video: true },
    { name: "6-7 next to a Grinch", icon: "💚", hint: "Do the 6-7 on video beside any Grinch", video: true },
    { name: "Touch a basketball backboard", icon: "🏀", hint: "Jump and touch it on video", video: true },
    { name: "Go down a slide or swing on a swing", icon: "🛝", hint: "At a park or playground, on video", pts: 2, video: true },
    { name: "Land 3 bottle flips", icon: "🥤", hint: "Film all 3 landing", video: true }
  ]}
];

/* 4) END OF THE HUNT
   When the clock hits zero every phone shows "Time's up", then a suspense countdown set to
   Carol of the Bells, then the winner reveal and the photo gallery. No voting.
*/
const FINALE = {
  introSeconds: 8,      // "Time's up" screen (gives last-second uploads time to land)
  suspenseSeconds: 18,  // countdown to the reveal: 16 bars of Carol of the Bells
  polls: []             // end-of-game voting is off
};

/* 5) LIVE EVENTS
   Each one fires ONCE at a random moment inside its window (only when autoEvents is true).
   window: [start, end] as a fraction of the hunt (0 = start, 1 = end).
   e.g. [0.2, 0.5] = somewhere between 20% and 50% of the way through.
   You can also fire any of these by hand from the host page.

   Types:
   - "message": just a pop-up on every phone
       { type:"message", title, text }
   - "bonus":   a limited-time task appears for everyone
       { type:"bonus", title, text, task, pts, minutes, firstOnly }
       firstOnly:true = only the FIRST team to upload gets the points
   - "points":  add or remove points
       { type:"points", title, text, target:"leader"|"last"|"all", pts }   (pts can be negative)
   - "steal":   move points from one team to another
       { type:"steal", title, text, from:"leader", to:"last", pts }
*/
const EVENTS = [
  { id: "welcome", window: [0.02, 0.05], type: "message",
    title: "🎄 Let the hunt begin!",
    text: "Stick with your team, stay safe on the roads, and have fun!" },

  { id: "coal", window: [0.40, 0.55], type: "steal",
    title: "🪨 COAL DELIVERY",
    text: "The leading team got coal in their stocking! 3 points go to last place.",
    from: "leader", to: "last", pts: 3 },

  { id: "miracle", window: [0.65, 0.80], type: "points",
    title: "🎁 Christmas Miracle",
    text: "The team in last place gets +4 points. Don't give up!",
    target: "last", pts: 4 },

  { id: "final-stretch", window: [0.85, 0.90], type: "message",
    title: "⏳ Final stretch!",
    text: "Not much time left. Start heading back soon!" }
];
