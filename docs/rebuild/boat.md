# Boat rebuild spec

Measured from the reference deck with `window.__deck.test.seek` at 1600×900. The deck's public `view.cam` is the 2D overlay camera, so the poses below are framing targets.

Beats sampled: boat b0 0.6 / 2.0 / 3.6, b1 1.0 / 3.0 / 5.2, b2 1.0 / 3.0 / 5.2. b1 after ~3s is the underwater split, which is our surface scene, not this one.

## Beats we match

| Our local | Reference | Framing |
| --- | --- | --- |
| 1.6s start | b0 @ 2.0s | Wide sea. Horizon ~42% from the top. Small sun left of center, just above the horizon. Boat on the right, in the water. |
| 7s middle | b1 @ 1.0s | Same wide framing, glitter column under the sun, chain at the near bow. |
| 12s end | b2 @ 3.0s | Lower, closer. Dark chop fills the foreground. Sun nearer the horizon. Then a short handoff into the existing surface camera. |

## Camera

- Wide: eye about (−0.15, 0.52, 6.8), look (0.9, 0.08, −0.4), FOV 34°. About 3–4° pitched down so the horizon sits near 40% from the top. Camera is just above the water.
- Close: eye lower (~0.36) and nearer, FOV ~38°, waves large in the foreground.
- 9:16: same horizon fraction, boat pulled toward center so the hull and the headline both fit, FOV ~42°.

## Sun

Small disc, about 2.0–2.5° across, sitting just above the horizon left of center (around 38% across and 36% down in the wide shot). Core may be bright enough to bloom. The halo stays tight. It is not a milky orb.

Direction used by the boat sky and the boat water: about `normalize(−0.28, 0.055, −0.96)`. The legacy ocean sun is restored at the surface handoff so surface and deep lighting stay as they are.

## Sky

One shader on a sphere parented to the camera. Direction is the local sphere position (highp), never `dir.y` as a divisor. No texture at the horizon.

Sampled on b0 @ 2.0s where the pixel missed the sun:

- Zenith `#313D46`
- High cloud `#353E45`
- Warm horizon `#DDCCB0`
- Water under the glitter `#1C322F`, darker patches `#032226`

Overhead is a dark storm. It brightens to warm cream at the horizon. Clouds are layered, soft, and include elevation in the noise domain so a column of pixels is not a constant. Blue-noise dither on the gradient. Clouds fade out before `dir.y = 0` so the horizon is one clean line. The boat sky is hidden from 41.15s onward; the existing ocean sky covers surface and deep.

## Water

Dark teal body, several Gerstner octaves, fresnel toward the same cream horizon color the sky uses. A narrow glitter column directly under the sun (`pow` above 2000). Choppy in the foreground, calm enough at the horizon that the line does not tear. This water mesh is shown only while the boat chapter is on screen. The existing Gerstner plane returns for the surface slide.

## Boat and chain

Hull sits in the water: the brim is at the wave height, the lower hull is under it. Gentle bob and roll from the same wave function the shader uses. A short riveted chain sags from the bow into the water. The long underwater chain used by surface and deep is unchanged.

## Grade

AgX on the boat scene only. Exposure about 0.84 so the teal stays dark and only the sun disc clips. Bloom threshold stays 1.1, intensity lowered so the disc does not become a white ball.
