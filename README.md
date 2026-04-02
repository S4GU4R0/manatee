# Manatee 🦭

BPMN diagrams, the chill way. A minimal web app for creating flowcharts.

## Features

- **Minimal DSL** — simple text-based syntax for diagrams
- **Subprocess support** — expand inline or zoom into modals
- **Offline first** — works without internet via service worker
- **Shareable** — diagrams encoded in URL
- **Mobile-friendly** — responsive design with touch controls
- **~20KB total** — vanilla JS, no frameworks

## Usage

```bash
# Serve locally
python -m http.server 3000

# Or use the npm script
npm run dev
```

## DSL Syntax

```
start:start "Begin Here"
task:process "Do Something"
end:end "All Done"

start -> process -> end
```

## Tech Stack

- Vanilla JavaScript
- [Pico CSS](https://picocss.com/) — minimal CSS framework
- SVG for rendering
- Service Worker for offline support
```

## License

MIT
