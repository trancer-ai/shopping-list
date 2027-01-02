# Skins design

**Why:** the owner wants to restyle the app for a while using an HTML palette, and to swap looks easily from now on.

## Goals
- Two skins: `classic` (today's look) and `kpop` ("K-Pop Shoppers").
- The skin is chosen on the server and applies to everyone.
- Adding a skin means adding one folder, without touching app code.
- Skins work offline, artwork included.

## Not included
- No skin picker in the app, and no skin per person.
- The app does not read palette HTML files directly. Each one is converted by hand.
- No change to items, the database, syncing or how any control works.

## Approaches
1. **`SKIN` setting on the container (chosen).** Switching means changing one value in Portainer and redeploying.
2. Setting in the database. No redeploy, but needs a protected admin page or manual database edits.
3. Skin built into the image. Simplest, but every switch needs a code change and a build.

## How it works
- Each skin is a folder, `client/public/skins/<name>/`, holding `skin.css`, `skin.json` (app title, browser bar colour) and any artwork. Everything in the folder is kept offline.
- Classic is the exception: it is the app's built-in look, with no folder, so the fallback can't break.
- `styles.css` takes every colour, corner, shadow and font from named values. Its defaults are the classic look. A skin overrides those values and adds nothing else. Everything structural (banner, toolbar, rows) is in `client/src/skinLayout.css`, shared by all skins, and a test enforces this. The guide is `docs/skins.md`.
- Colours now written inside components (popup, status message, badges, Add button) move to the same named values. Category badges get one value per category.
- The server reads `SKIN` at startup and puts the skin's stylesheet, title and bar colour into the page before sending it, so there is no flash of the old look.
- The server also puts the skin into the service worker, so changing skins refreshes each phone's offline copy, including the artwork.
- If `SKIN` is missing, misspelt or its folder is broken, the app uses `classic` and logs a warning. It never fails to start because of a skin.
- `docker-compose.yml` lists `SKIN=classic`, so merging this changes nothing visible until the setting is changed.

## K-Pop Shoppers look
- Title "K-Pop Shoppers" in the banner and browser tab. An icon already on a home screen keeps its existing name.
- Banner: Concert Superstar artwork, dark overlay, items remaining, progress bar showing the share of items ticked. Artwork is resized to about 0.3 MB.
- Page `#FFF7FC`, rows `#FFF0F8`, borders `#E9D5F3`, text `#38264A`, 18px cards and 13px buttons.
- Add and Save: gradient `#D91C78` to `#9333EA`, the same for every category.
- Quantities `#0B6E80`, remove `#C2255C`, notes `#6B5980`, ticked names `#7A6889`. These are darker than the palette so they can be read easily.
- Ticks `#B7E878`. Swipe label `#7955B8`, then the gradient once far enough.

| Category | Colour |
|---|---|
| F&V | `#B7E878` |
| Meat | `#FF7894` |
| Deli | `#FFB38A` |
| Bakery | `#FFD36E` |
| General Food | `#FF9BCB` |
| Personal | `#A77BFF` |
| Cleaning | `#7C9BFF` |
| Cold Things | `#63DFF2` |
| Utilities | `#806D91` |

Deli and Cleaning are blends, because the palette has too few distinct colours for nine categories.

## Checks
- Classic looks the same as before, compared by screenshot on phone and computer sizes.
- Server tests for a valid, missing, misspelt and broken skin.
- Switching skins updates an already installed app, which then opens offline in the new skin with its artwork.
- Ticking, swiping, dragging, editing and scanning still work in both skins.

## Owner decisions
The artwork may be public. The original 10 MB palette file stays out of git; only the resized artwork is added.
