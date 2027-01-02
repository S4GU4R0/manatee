# Manatee 🦭

BPMN diagrams, the chill way. Write a process as text and get a clean, readable diagram that works on a phone and with no connection.

## Features

- **Small text language** for diagrams: eight BPMN-style node types, labeled arrows, loops and nested subprocesses
- **Readable layout**: arrows run straight with right-angle bends, labels never overlap, text wraps instead of being cut, and colors meet WCAG contrast in light and dark mode
- **Flow direction**: top to bottom or left to right, picked automatically for the screen size or set by hand
- **Phone friendly**: one pane at a time, pinch to zoom, drag to pan, tap a subprocess to open it
- **Works offline**: a service worker caches every file after the first visit, and nothing loads from another site
- **Shareable**: the diagram is stored in the page address
- **Image links**: a PNG or SVG of any diagram from the same link data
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
start "Order received" -> check "Check stock" -> inStock "In stock?"
inStock -"Yes"-> pack "Pack the order" -> ship "Ship it" {
  s "Packed" -> label "Print label" -> pickup "Hand to carrier" -> e "Shipped"
} -> done "Order complete"
inStock -"No"-> reorder "Reorder from supplier" -> check
```

- A node is its name. Quoted text next to it is its label: `check "Check stock"`. The bracket form `check["Check stock"]` means the same.
- A type word goes after the name, in any order. The type words are `start`, `end`, `task`, `gateway`, `event`, `data`, `annotation` and `sub`. A type word is only needed when the shape is not obvious.
- Start and end come from the arrows. Nothing points into a start. An end points nowhere. A label ending in `?` makes a decision (gateway).
- A node is defined inline the first time it appears, anywhere in a chain. Later lines use the name only. For example, `B -> F` attaches to the existing `B`.
- Arrows chain: `a -> b -> c`. The `&` sign branches apart and joins back: `g -> a & b -> j`.
- An arrow label sits on the arrow in quotes: `inStock -"Yes"-> pack`.
- A node followed by `{` holds a subprocess until `}`. `} -> next` closes it and connects it.
- Arrows to or from an `annotation` draw as dotted lines with no arrowhead, and arrows to or from `data` draw dotted with an open arrowhead, as in BPMN.
- Mistakes are listed with their line numbers, and the rest of the diagram still draws.

Old lines still work: `task:check "Check stock"` and `b [label: "Yes"]`.

## Image links

The same `d` value as a share link gives a picture: `https://n8n.saguaroprole.com/webhook/manatee.png?d=<d>`, or `.svg` for an SVG. Add `theme=dark` for dark colors, or `dir=TD` or `dir=LR` to set the direction (the default is auto).
The command palette has **Copy PNG image link** for the diagram on screen.
An n8n workflow on the owner's server draws the image and wsrv.nl makes the PNG, so both see the diagram, and an image link needs a connection.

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
