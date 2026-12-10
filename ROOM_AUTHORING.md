# Room authoring

Production rooms live in `src/rooms/`, one source file per room. `src/rooms.ts` is the registry and public import facade. The registry order is the campaign order; each room's stable `id` is declared once in its room file and the registry key is derived from it.

## Edit a room

Use tile coordinates in room sources. The shared helpers convert points and rectangle edges to the 256-unit room grid. Use `point(x, y)` for positions, `area(left, top, right, bottom)` for rectangles, and `tileRect(x, y)` for a one-tile region centered at a tile coordinate. Rectangle edges can use fractional tile coordinates where a narrow passage or precise opening needs them. Keep movement values in world units per tick and label authored durations as seconds or ticks at the asset boundary. `src/rooms/` contains one module per production room; `src/rooms.ts` shows how they are ordered.

Keep walls, doors, plates, passages, sockets, pits, and other controls as separate regions with stable, unique IDs. A one-way passage can also require empty hands (`emptyHands: true`), which displays its **NO CARGO** restriction and lets a room provide an avatar route that a carried item cannot use. For a plate controlled platform, omit `doorId` and link the platform through `plateId`. A platform's `rect` is its starting deck footprint; `end` is the displacement from that starting footprint, in the x/y direction. Place a standable safe shore at each stop.

An object portal pairs its input `rect` with a marked floor `output` point. Set `accepts` to one of the room's cell types. Keep the input away from the avatar machine and other interactions, and leave a clear space to pick up an item at the output.

## Copy and register a room

Copy a small source such as `src/rooms/pulseChamber.ts`, give the room a new stable ID, then edit its geometry and hint. Object IDs need to be unique within the room. Add the imported room to the ordered list in `src/rooms.ts` where it belongs. The registry assembles the campaign pack and applies shared defaults such as edge doors. The pack builder derives the registry key from `room.id`.

## Triggered doors

For a door that starts open and closes after a threshold is crossed, set its `initialOpen` to `true` and add a `doorTriggers` entry with `id`, `rect` and `doorId`. Link an ordinary plate if the player should be able to reopen the door. Each target accepts one trigger. Keep its rectangle inside the room and clear of walls, machine and exit. Both dimensions must exceed one movement step. A trigger may overlap its plate or a doorway.

Any avatar's footprint touching the trigger interior activates it for that timeline branch. The door then stays open while a linked plate is held, with closure deferred while someone occupies it. Rewinding restores the historical activation state and reconciles the destination avatars. The threshold marker shows its activation and connects to its target door. Set `showConnector: false` to hide the dotted line while keeping the marker visible, as in `holdThatThought.ts`.

## Preview through Levels

Start the local app with `npm start` and use Levels to preview a registered room. This uses the assembled asset and validation path of the production campaign. A room that fails validation reports its room and field. Historical verification fixtures are separate from production rooms.

## Edit a draft in the browser

With the local app running, open [the room editor](http://127.0.0.1:4173/editor.html). Start a new room, copy a campaign room, or open a Snapback room JSON file. Use the map tool to add objects, drag to move or resize them, and use the inspector for precise values and links. Play from start runs an isolated attempt. Back to edit restores the draft and selection.

Download JSON to keep a draft or hand it off for integration into a room source file. The file contains an assembled room asset with explicit edge doors and already clipped walls. When integrating it, preserve those openings and use that asset directly instead of applying `withEdgeDoors` again.

Use the tool buttons for common objects, or choose another tool from the dropdown. To place a Closing door, draw the doorway and then the trigger on the far side. Use Undo and Redo to step through draft edits. With a map object selected, use Ctrl+C and Ctrl+V to place an offset copy.
