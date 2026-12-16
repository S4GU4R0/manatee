# Manatee 🦭

BPMN diagrams, the chill way. Write a process as text and get a clean, readable diagram that works on a phone and with no connection.

## Features

- **Small text language** for diagrams: eight BPMN-style node types, labeled arrows, loops and nested subprocesses
- **Readable layout**: arrows run straight with right-angle bends, labels never overlap, text wraps instead of being cut, and colors meet WCAG contrast in light and dark mode
- **Flow direction**: top to bottom or left to right, picked automatically for the screen size or set by hand
- **Phone friendly**: one pane at a time, pinch to zoom, drag to pan, tap a subprocess to open it
- **Works offline**: a service worker caches every file after the first visit, and nothing loads from another site
- **Shareable**: the diagram is stored in the page address
- **No build step**: vanilla JavaScript modules, about 42 KB compressed including Pico CSS

## Usage

```bash
# Serve locally, then open http://localhost:3000
npm run dev

# Run the tests (Node 18 or newer)
npm test
```

Opening `index.html` straight from disk won't work, because browsers block JavaScript modules and service workers on `file://` addresses. Any static web server works, and the app can live in a sub-folder.

## Syntax

```
// Lines starting with // are comments
start:start "Order received"
task:check "Check stock"
gateway:inStock "In stock?"
task:pack "Pack the order"
task:reorder "Reorder from supplier"
sub:ship "Ship it" {
  start:s "Packed"
  task:label "Print label"
  end:e "Shipped"
  s -> label -> e
}
end:done "Order complete"

start -> check -> inStock
inStock -> pack [label: "Yes"]
inStock -> reorder [label: "No"]
reorder -> check
pack -> ship -> done
```

- A node is `type:id "Label"`. The types are `start`, `end`, `task`, `gateway`, `event`, `data`, `annotation` and `sub` (subprocess).
- An arrow is `a -> b`, and arrows can chain: `a -> b -> c`. Add `[label: "Yes"]` after a target to label that arrow.
- A subprocess holds its own nodes and arrows between `{` and `}`.
- Arrows to or from an `annotation` draw as dotted lines with no arrowhead, and arrows to or from `data` draw dotted with an open arrowhead, as in BPMN.
- Mistakes are listed with their line numbers, and the rest of the diagram still draws.

## Keyboard

- **Ctrl or Cmd + K**: command palette
- On the diagram: arrow keys pan, `+` and `-` zoom, `0` or `f` fits the diagram, Enter opens a subprocess or jumps to a step's line
- In the editor, Tab indents. Press Escape, then Tab, to move focus on.

## Tech stack

- Vanilla JavaScript modules
- [Pico CSS](https://picocss.com/) 2.1.1, stored in `vendor/` so it works offline
- SVG for drawing
- Service worker for offline use

## License

MIT
