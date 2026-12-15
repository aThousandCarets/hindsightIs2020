# Hindsight is 2020

A fast, zero-dependency fog-of-war maze puzzle game for the web.

Begin at the glowing **Start** tile along the bottom edge and uncover the hidden winding path upward to the **Finish** tile on the top edge. Every revealed path tile extends your streak; every void tile costs a move, resets your streak, and snaps adjoining walls into view in hindsight.

## Features

- **Daily UTC & Practice modes** across **5×5**, **7×7**, and **9×9** chordless grids (guaranteed solvable, zero 2×2 path clumps).
- **Accessible by design:** Full keyboard navigation (`Arrow` keys / `WASD` + `Enter` / `Space`), semantic `role="grid"` + `aria-live="polite"` status announcements, reduced-motion haptic guard, and three WCAG AA/AAA themes (**Warm Basalt**, **Black Label OLED**, and **Sunlit Linen**).
- **Spoiler-free sharing:** Copy a compact move-rhythm summary card without revealing the maze geometry.
- **Static & zero dependencies:** Pure HTML, CSS, and vanilla JavaScript.

## Local Verification

Run the built-in Node test suite from this repository:

```sh
node --test tests/*.mjs
```

## License

© 2026 aThousandCarets, LLC. All rights reserved.

This project and its source code are the proprietary property of **aThousandCarets, LLC**. You may not use, distribute, or modify this code without prior written permission from aThousandCarets, LLC.
