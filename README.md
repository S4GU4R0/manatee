# Manatee 🦭

BPMN diagrams, the chill way. Write a process as text and get a clean, readable diagram that works on a phone and with no connection.

## Features

- **Small text language** for diagrams: starts, ends and decisions worked out from the arrows, eight BPMN-style step types, labeled arrows, loops and nested subprocesses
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
// Order handling
order "Order received" -> check "Check stock"
check -> inStock "In stock?"
inStock -> pack "Pack the order" [Yes]
inStock -> reorder "Reorder from supplier" [No]
reorder -> check

pack -> ship "Ship it" {
  packed -> printLabel -> handToCarrier -> shipped
} -> done "Order complete"
```

- **Arrows make the diagram.** `a -> b -> c` is a complete diagram: naming a step in an arrow is enough to draw it.
- **Words go in quotes**, once per step, wherever you like: `a "Label"`, on its own line or inside a chain. A step without words shows its name, so `packOrder` and `pack_order` both read "Pack order".
- **Arrow labels go in brackets** after the step the arrow points to: `a -> b [Yes]`. The longer `[label: "Yes"]` works too.
- **A subprocess** is a step with its own steps between `{` and `}`.
- Arrows to or from an `annotation` draw as dotted lines with no arrowhead, and arrows to or from `data` draw dotted with an open arrowhead, as in BPMN.
- Mistakes are listed with their line numbers, and the rest of the diagram still draws. A new name one letter away from a step you described gets a "Did you mean" note.

### How a step gets its type

The first line that fits decides:

| The step | is drawn as |
| --- | --- |
| has its own steps in `{ }` | subprocess |
| has more than one way out, and ends in `?` or has labels on those arrows | gateway |
| has nothing leading to it | start |
| has nothing after it | end |
| has more than one way out | gateway |
| is anything else, or isn't connected | task |

Each subprocess has its own start and end. When a loop goes back to the first step, something does lead to it, so it is a task; put a step before it to get a start.

To choose the type yourself, write it in front: `task:check "Check stock"`. The types are `start`, `end`, `task`, `gateway`, `event`, `data`, `annotation` and `sub`. `event`, `data` and `annotation` are never guessed.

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
