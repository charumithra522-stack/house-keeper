# Lighthouse Keeper

A browser-based HTML5 Canvas and JavaScript game where you operate the harbor lighthouse to expose hidden reefs, collect floating oil barrels, and guide ships safely through the night.

## Project Structure

```text
house keeper/
├── index.html          # Main HTML entry point & HUD/overlay markup
├── style.css           # Responsive dark maritime UI styling
├── game.js             # Modular game engine (Audio, Input, Entities, Renderer, Engine)
└── assets/
    ├── sprites/        # Sprite assets directory
    ├── backgrounds/    # Background art directory
    ├── audio/          # Audio assets directory
    └── ui/             # UI icons (favicon.svg)
```

## Controls

- **Mouse / Touch** or **Left / Right (`A` / `D`)**: Aim the lighthouse beam
- **Hold Left Click** or **Space**: High Beam (wider, brighter, faster ship signaling; consumes lamp oil)
- **P / Esc**: Pause or resume shift
- **M**: Mute or unmute audio

## Running the Game

Open `index.html` directly in any modern browser, or serve the folder locally:

```bash
npx serve .
```
