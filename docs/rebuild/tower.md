# Tower rebuild spec

Measured from the reference deck with `window.__deck.test.seek` at 1600×900 (render buffer 1600×900, view 1920×1080). The deck's public `view.cam` is the 2D overlay camera (identity, position 0). These poses are framing targets, not copied matrices.

Beats sampled: tower b0 0.6 / 2.2 / 3.6, b1 0.8 / 2.4 / 4.4, b2 1.2 / 3.5 / 6.2, b3 1.5 / 4.5 / 8. Our 16s scene covers the salt-flat chapters (b0–b2, 16s). b3 is the star climb and is outside this scene.

## Beats we match

| Our local | Reference | Framing |
| --- | --- | --- |
| 1.2s start | b0 @ 2.2s | Page fills most of the frame. A salt strip and its reflection sit along the bottom. Sky only in the corners. |
| 8s middle | b1 @ 2.4s | Hero. Tall folded page on the right, ~75% of frame height. Open blue sky on the left for the headline. Horizon on the open left is about 38–42% from the top. |
| 14.5s end | b2 @ 3.5s | Closer crop of the page. Peach sky remains in the right gap. Still the salt world, so the sea handoff can start. |

## Camera

- Middle, 16:9: eye about (−5.2, 1.45, 9.4), look (1.9, 2.35, 0), FOV 30°. Low, left of the page, slight upward pitch so the page stands tall.
- Start: closer, FOV ~26°, page dominates, salt still visible at the bottom.
- End: ease toward the page, FOV ~28°, peach sky kept in frame.
- 9:16: page centered, camera further back, FOV ~36°, top 16% of the frame left as sky so the headline is not on the card.

## Sky

Sampled where the pixel was sky, not paper (b1 @ 2.4s):

- Zenith `#3D6795`
- Upper sky `#436C98`
- Mid sky `#5B7B9E`
- Horizon band `#F4E8E0`
- Near salt `#CCB2AA`

Gradient is blue at the top, peach only in a soft band at the horizon. Clouds are a few soft wisps, brighter on the sun side (low, to the right), faded out before the horizon. No HDR white in the sky. A handful of birds on the left is enough.

## Page

One tall sheet standing on the floor, plus a flap folded back along the top edge. The sheet fills most of the frame height in the hero. Chart (the wallet's 30-day curve) is printed on the face. Small page number, bottom right. No side wall, no stack, no box behind the sheet.

## Floor

Planar mirror of the page and the sky (reflected camera into a render target), slightly blurred, with roughness noise and faint crack lines. Fresnel: stronger mirror toward the horizon, more salt color looking down. Horizon is the reflected peach band, not a white frame.

## Grade

ACES, exposure about 0.82, contrast 1.04. Shader output stays at or under 1 except nothing: the page is paper `#F4F0E8`, not a value above 1. Nothing in the frame should clip to pure white.
