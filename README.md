# Lighthouse Keeper

A browser-based 2D HTML5 Canvas and JavaScript game where you play as the island's lighthouse keeper — repairing critical systems, collecting supplies, dodging storm hazards, and sweeping the lantern beam to guide ships safely to harbor across four escalating levels.

## Objective

Restore all three lighthouse systems (**Generator**, **Lighthouse Lamp**, and **Repair Station**) before the night timer runs out while keeping harbor hull integrity intact and guiding incoming vessels past hidden reefs.

## Features

- **Responsive HTML5 Canvas Engine**: DPR-scaled rendering with `requestAnimationFrame` loop, clamped delta time, and proportional resize handling.
- **Professional Main Menu**: Animated lighthouse background, Play Game, Level Selection (with lock/complete session tracking), Instructions, Sound On/Off, and Exit confirmation.
- **Detailed 2D Island Environment**: Lighthouse tower with stripes/door/window/gallery, sandy beach cove with foam, layered rocky cliffs, generator shed, repair station workshop, wooden pier, pine trees, drifting clouds, moon & stars.
- **Animated Player Character**: Smooth `WASD` / `Arrow Key` movement with acceleration, friction, island boundaries, and axis-separated AABB wall collisions (`idle`, `walking`, `interacting`, `repairing`).
- **Interaction System (`E`)**: Contextual `[E]` prompts with ground rings for Generator, Lighthouse Door, Repair Station, Supply Crate, and Lantern Post.
- **Collectible System**: Floating animated **Repair Tools (`🔧`)**, **Electrical Components (`⚡`)**, **Generator Parts (`⚙`)**, and **Maintenance Materials (`🪵`)** with real gameplay effects and live HUD counters.
- **Restoration Mechanic (`R`)**: Hold `R` near damaged components to repair them with live progress bars, wrench/spark animations, audio chimes, and objective updates.
- **Dynamic Storm & Hazards**: Level-scaled rain particles, dark faster clouds, ocean swell, wind push, and telegraphed lightning strike zones with fair `1.4s` invulnerability frames.
- **Complete Audio System**: Procedural Web Audio API sound effects, ocean/wind ambience, master volume control, and mute toggle (no external audio files required).
- **Live Gameplay HUD**: Score, Ships Saved, Level/Night, Countdown Timer, Energy/Oil Meter, Hull Integrity, Restoration `%`, Inventory Strip, and Active Objective banner.
- **Scoring & Persistence**: Points for collectibles, repairs, and guided ships, plus Time and Hull bonuses on completion; best score persists via `localStorage`.

## Levels

1. **Level 1: Broken Lighthouse** — Beginner tutorial level with light rain, calm seas, and full restoration flow.
2. **Level 2: Rising Storm** — Stronger rain, wind push, darker clouds, and telegraphed lightning hazard zones.
3. **Level 3: Power Restoration** — Heavier seas, tighter countdown, increased reefs, and multi-station restoration.
4. **Level 4: The Final Light** — Peak gale conditions; completing all systems triggers the celebratory victory sequence and final completion screen.

## Controls

| Action | Key / Input |
| :--- | :--- |
| Move Keeper | `WASD` or `Arrow Keys` |
| Aim Lighthouse Beam | `Mouse` / `Touch` |
| High Beam (Boost) | `Hold Left Click` or `Space` |
| Interact (Doors / Objects / Generator) | `E` |
| Repair Damaged System | `Hold R` |
| Pause / Resume | `P` or `Esc` |
| Mute / Unmute Audio | `M` |

## Technology Stack

- **HTML5 Canvas** (2D rendering)
- **Vanilla JavaScript (ES6+)** (modular single-file engine, zero external dependencies)
- **CSS3** (responsive layout, transitions, glassmorphism UI)
- **Web Audio API** (procedural SFX and ocean/wind ambience)

## Project Structure

```text
house keeper/
├── index.html          # Entry point, HUD, and menu/state overlays
├── style.css           # Responsive dark maritime UI & transitions
├── game.js             # Complete modular game engine
├── README.md           # Project documentation
└── assets/
    ├── sprites/        # Sprite assets directory
    ├── backgrounds/    # Background art directory
    ├── audio/          # Audio assets directory
    └── ui/
        └── favicon.svg # Custom lighthouse favicon
```

## Installation & Running

No build step or package installation is required.

- **Direct**: Open `index.html` in any modern browser.
- **Local Server** *(optional)*:
  ```bash
  npx serve .
  ```

## Verification & Testing

- Syntax verified with `node --check game.js` (exit code `0`).
- Asset path verified: `assets/ui/favicon.svg`, `style.css`, and `game.js` all exist and load cleanly.
- All 4 levels are wired sequentially (`Level 1 → 2 → 3 → 4 → Victory`) with lock/completion state tracking, clean restarts, pause/resume timer handling, and single `requestAnimationFrame` loop / listener initialization.
