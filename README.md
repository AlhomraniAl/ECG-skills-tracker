# ECG skills tracker

A personal page for practising ECG reading and tracking progress. It is a plain website: no build step, no server and no sign-in.

## What it does

- **Practice:** 56 patterns (27 rhythm strips and 29 12-lead ECGs), plus drills for rate, PR, QRS, QT and axis, with calipers and an exam mode
- **Spaced review:** missed patterns come back the next day, known ones after longer gaps
- **Progress:** accuracy by area, a 30-day chart, confidence check and daily goal
- **Atlas:** what to see, what to do and the look-alikes for every pattern
- **Skills and cases:** self-rated skills and a log of real ECGs (never enter patient identifiers)
- **Tools:** report writer, and calculators for rate, QTc, axis, LVH, modified Sgarbossa and ST elevation limits

## Run it

Open `index.html` in a browser, or turn on GitHub Pages: **Settings > Pages > Deploy from a branch > main > / (root)**.

## Your data

Progress is saved in your browser's local storage and is never sent anywhere. Use **Progress > Download backup** and **Restore a backup** to move it to another device or browser.

## Files

| File | Contents |
| --- | --- |
| `index.html` | Page structure and styles |
| `ecg.js` | ECG drawing engine and pattern library |
| `app.js` | Practice, scheduling, storage, cases and calculators |
| `img/bg-light.jpg` | Light theme background |

## Note

Traces are drawn by computer for teaching and are not patient recordings. This supports study, not clinical decisions. Follow your local protocols and ask a senior.
