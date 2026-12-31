# CricVerse

Your Game. Your Tournament. Every Run Counts.

## Status: Part 1, engine only

This build contains the scoring, fixture, points-table and leaderboard engines
with their tests. App screens, Firebase, offline storage, player joining and
Google Sheets are not included yet. Do not deploy this build.

## Files

- js/config.js: settings entered in the generator
- js/scoring-engine.js: ball-by-ball scoring, undo and corrections
- js/tournament-engine.js: fixtures, points table, NRR and leaderboards
- tests/index.html: open in a browser to run the tests

## How scoring works

Each delivery is a separate event with a unique id and sequence number. The
score is rebuilt from those events, so undo and corrections update every total.
Undo adds a cancelling event and never deletes history.

## Security

The Firebase web config is safe to publish. Access is controlled by database
rules. Never put a service-account key in this project.
