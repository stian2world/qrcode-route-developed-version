# Walkie 走走 — walk + talk

A phone web app for walking around NYC with your saved places:

- **Explore / 逛逛** — tells you when you pass a saved place, recommends nearby places by type (food, parks, museums…), and walks you there with voice turn-by-turn directions (earphones, no need to look at the phone).
- **Plan my day / 规划行程** — line up places before you go, with walking, subway and PATH times ("catch the 12:40 PM PATH").
- English and Chinese, voice or tap.

## Files

```
index.html            the app (open this)
manifest.webmanifest  "Add to Home Screen" name + icon
icons/                app icons
walk/                 app code + styles
data/                 saved places, PATH timetable, subway trips, map shapes
vendor/               MapLibre map library (works offline)
netlify.toml          Netlify settings
```

## Deploy

Upload **everything in this folder** (keep the sub-folders) to the root of a GitHub repo connected to Netlify. Open the Netlify URL on your phone in Safari (GPS + microphone need https), then Share → Add to Home Screen.
