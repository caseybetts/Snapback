# Snapback

Snapback is a browser puzzle game with 23 rooms, keyboard controls, and mobile touch controls. Rewind the room, work with your earlier selves, and reach the exit without blocking a recording's path.

## Play locally

With Node.js and npm installed, run these commands from the project folder.

```sh
npm ci
npm start
```

Open [Snapback](http://127.0.0.1:4173/) in your desktop browser. Use the **arrow keys** or **W/A/S/D** to move, including diagonally, and **Space** to interact. On a touchscreen, use the left joystick and the **Interact** and **Restart** buttons. The top clock follows your current room time, including any time you spend before zero after rewinding. Press **R** for a fresh attempt in the current room. Refreshing or reopening the game in the same browser also starts a fresh attempt in your saved room.

In **The Crossing**, record yourself holding a pressure plate, then let your replay open the way. **Double Lock** requires two replays at once. Watch the machine's rewind duration and clear the paths your earlier selves will follow.

As you progress, look for one-way passages, latching relays, fragile bridges, and periodic shutters. Carry cells to matching sockets or send them across a barrier through an object portal. You can rewind while holding a cell. Your earlier self still has to bring its own version back to the machine. In the pit rooms, ride the deck between shores before stepping off.

## Build

`npm run build` compiles the TypeScript and copies the page assets to `dist/`. Serve that directory over HTTP. The game runs in the browser with no runtime dependencies.

For GitHub Pages, set **Settings → Pages → Source** to **GitHub Actions**. The **Deploy Snapback to GitHub Pages** workflow builds and publishes `dist/` on pushes to `main`. The published artifact contains `index.html`, `styles.css`, `js/`, and `assets/` at its root, with relative paths that work under the repository URL.

The [unit design](UnitDesign.md) describes the simulation, campaign, and planned verification scenarios.

See [ROOM_AUTHORING.md](ROOM_AUTHORING.md) for instructions on editing and previewing production rooms.

See [AGENTS.md](AGENTS.md) for the project's V-model workflow, including when the human starts coding, verification, and playtesting.
