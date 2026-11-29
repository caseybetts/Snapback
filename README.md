# Snapback

Snapback is a keyboard puzzle game for a desktop browser. Rewind the room, work with your earlier selves, and reach the exit without blocking a recording's path.

## Play locally

With Node.js and npm installed, run these commands from the project folder.

```sh
npm ci
npm start
```

Open [Snapback](http://127.0.0.1:4173/) in your desktop browser. Use the **arrow keys** to move, **Space** to activate the machine while inside it, and **R** to restart the current room.

In **The Crossing**, record yourself holding a pressure plate, then let your replay open the way. **Double Lock** requires two replays at once. Watch the machine's rewind duration and clear the paths your earlier selves will follow.

The laboratory has ten rooms. As you progress, look for one-way passages, latching relays, fragile bridges, and periodic shutters.

## Build

`npm run build` compiles the TypeScript and copies the page assets to `dist/`. Serve that directory over HTTP. The game runs in the browser with no runtime dependencies.

For GitHub Pages, publish the contents of `dist/` as the static site. Keep `index.html`, `styles.css`, `js/`, and `assets/` together. The page and its assets use relative paths so the game can load below a repository URL.

The [unit design](UnitDesign.md) describes the simulation, campaign, and planned verification scenarios.
