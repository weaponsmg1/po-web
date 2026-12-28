# Penumbra: Overture Web

A browser port of Penumbra: Overture running directly in the browser using WebAssembly and WebGL based on the original HPL1 engine (NakedPenumbra)

Play it here: https://weaponsmg1.github.io/po-web/

# How to Play
- Open the site in your browser

- Click Download & Play to cache the game files

- After the first download all files are saved in your browser (IndexedDB) so next time you just press Play without downloading again

# About the Port
This is a WebAssembly build of the original C++ HPL1 engine compiled with Emscripten

Everything runs client-side in the browser as a static site without any backend

# Features
- Full HPL1 engine running in WebAssembly + WebGL

- Browser caching via IndexedDB so you only download game files once

- Saves stored in the browser with Export / Import to JSON

- Mobile touch controls (virtual joystick, touch look, 1-9 hotbar with item binding, Hit button for melee weapons, Grab, Rotate, Throw, Holster, Run, Crouch, Jump, Flashlight)

- Settings menu with FPS counter, auto fullscreen, touch controls toggle for PC testing and touch sensitivity slider

# Controls

Desktop:
- WASD — Move
- Mouse — Look & Interact
- C — Crouch (Toggle, Ctrl is disabled so Ctrl + W won't close the tab)
- F — Flashlight
- Tab — Inventory
- Esc — Menu

Mobile / Touch:
- Left Stick — Move
- Drag — Look
- 1-9 — Hotbar / Bind items in Inventory
- Hit — Swing weapon (Hammer, Pickaxe, Broom)
- Grab / Rotate / Throw — Interact with objects
- Holst — Put away weapon
- Top buttons — Fullscreen, Inventory, Menu

# Run Locally
If you want to host or test it locally you just need Node.js

```bash
node serve.mjs
```

Then open http://localhost:8080/ in your browser

# Credits & License
Original [HPL1Engine](https://github.com/FrictionalGames/HPL1Engine), [PenumbraOverture](https://github.com/FrictionalGames/PenumbraOverture) and [OALWrapper](https://github.com/FrictionalGames/OALWrapper) by [Frictional Games](https://frictionalgames.com/)

Engine port based on [NakedPenumbra](https://github.com/atsb/NakedPenumbra) (GPL v3)

All game assets belong to [Frictional Games](https://frictionalgames.com/) — support the original game on [Steam](https://store.steampowered.com/app/22180/Penumbra_Overture/) or [GOG](https://www.gog.com/game/the_penumbra_collection)
