# CricVerse

Your Game. Your Tournament. Every Run Counts.

A free cricket scoring and tournament website. It uses HTML, CSS and plain
JavaScript, and runs on GitHub Pages, Firebase's free Spark plan and Google Sheets.

## Features

- Ball-by-ball scoring with extras, wickets, undo, corrections and Super Overs
- Offline scoring, automatic upload and recovery after a restart
- Tournaments with league, group, knockout and custom fixtures
- Points tables, net run rate, brackets, leaderboards and awards
- Player join links, codes and QR codes, with host approval
- Public live scores without signing in
- Google Sheets records, backup files, printing and a demo

## Set up Firebase

1. Create a project at https://console.firebase.google.com and stay on the Spark plan.
2. Create a Realtime Database (not Firestore) in Locked mode.
3. In Authentication, turn on Google and Anonymous sign-in.
4. In Authentication > Settings > Authorized domains, add YOUR_USERNAME.github.io.
5. In Project settings, register a web app and copy its config into the generator.
   Check that it includes databaseURL.
6. Copy firebase/database.rules.json into Realtime Database > Rules and publish.

## Set up Google Sheets

The Sheet needs these tabs: Tournaments, PointsTable, Matches, Batting, Bowling
and Squads. Do not rename the tabs or their headings. Keep the Sheet private.

1. Open the Sheet and choose Extensions > Apps Script.
2. Replace the code with apps-script/Code.gs, and paste in your Firebase API key.
3. Choose Deploy > New deployment > Web app. Set "Execute as" to Me and
   "Who has access" to Anyone. Approve the permissions.
4. Copy the URL ending in /exec into the generator, or into js/config.js.
5. Open Settings on the website and press Test connection.

"Anyone" lets the website reach the script. The script still checks the
signed-in Google account and only accepts the owner of the Sheet.
After changing the script, choose Deploy > Manage deployments > Edit > New version.

## Publish on GitHub Pages

1. Upload everything inside this folder to a public repository.
2. Choose Settings > Pages > Deploy from a branch, then main and / (root).
3. Open check.html on the website and run the Firebase check.

## Offline scoring and recovery

Each ball is saved on the phone before it is sent to Firebase. "Saved to cloud"
appears only after Firebase confirms it. After a restart, open the website and
choose Resume match. Open the website online once before relying on it offline.

Creating a match or tournament needs internet. Balls that have not uploaded are
lost if the phone is lost or its browser data is cleared first.

Only one phone can score a match at a time. Another can take over if needed.

## Roles

- Host: signed in with Google. Controls their own tournaments.
- Scorer: an approved member the host has promoted. Can score and correct matches.
- Player: joins with a link and appears in a team after approval.
- Viewer: can watch public tournaments but cannot change anything.

Firebase rules enforce these roles, not just the buttons on screen.

## Records and clean-up

Completing or archiving a tournament never deletes anything. After a tournament
is completed and saved to Google Sheets, "Free up Firebase" can remove its
ball-by-ball records. Final scorecards, tables and leaderboards stay.

## Free limits

- Firebase Spark: 100 connections at once, 1 GB stored and 10 GB downloaded a month
- Each open viewer or scorer page uses one connection
- Apps Script has daily limits on running time and requests
- Player photos are optional and shrunk to 96 x 96 pixels
- Firebase Storage is not used

Limits can change. Check https://firebase.google.com/pricing.

## Project files

- index.html, score.html, match.html: home, scoring and public scorecard
- tournaments.html, tournament.html, join.html: tournaments and joining
- settings.html, check.html: settings and the Firebase check
- demo*.html: the demo, stored only in the browser
- js/: application code. js/config.js holds your settings.
- sw.js: lets pages open offline
- firebase/, apps-script/: security rules and Google Sheets script
- tests/: automated tests, run from the generator

## Problems

- "Firebase is not configured": js/config.js has no Firebase settings.
- "unauthorized-domain": add your github.io address in Firebase.
- "PERMISSION_DENIED": publish the security rules again.
- "Not uploaded": tap the message on the scoring screen.
- Google Sheets does not answer: check the /exec URL and "Anyone" access.
- An old page is showing: wait a few minutes, then refresh.
