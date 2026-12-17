# CrazyCatToll3D
CrazyCattle but multiplayer

## v5
- **Vote after every round** (CS:GO style): map (SNOW, NIGHT, BACKROOMS) + mode (CLASSIC, TAG, BOMB TAG).
- **V** = vote to skip the round. 1-4 players: 3 yes (or everyone, if fewer than 3 are online). 5+ players: players-2.
- **CLASSIC**: tip them over, last one standing (storm, drones, items as before).
- **TAG**: 2-4 sheep = 1 tagger, 5-6 = 2, 7-8 = 3 ... Caught = you become a tagger. Whoever catches the last runner becomes the PREY
  (2x speed, 1.5x accel), everyone else freezes 5 s and then has .8x speed / 1.2x accel. Catch the prey = taggers win, prey survives 2 min = prey wins.
  3 min limit for the first part (runners win if time runs out). Taggers 1.5-2 km away from everyone slowly go blind.
- **BOMB TAG**: same number of bombs as taggers. Touch to pass it. When a fuse ends the holder gets +1 BOOM. Fewest booms after 3 min wins.
- Nobody dies in the tag modes (tipping over just gets you back up after 1 s).
- **Skins** (B, also on the title screen and during the vote): white / black / gold sheep, gokart, MX7, 599 EVO.
  Unlocked in chests (10 % per chest), saved under the player name in `skins.json`. The PIRATESHOPACCESS token unlocks all.
  Change skin until 20 s after GO.
- Gokart: speed 1.5, accel 2, brake 3, tip resistance .85. Cars: speed 2, accel 1.7, brake 2.8, resistance .7. Sheep: 1 / 1 / 1, .6.
- Cars: manual 6-speed without clutch (**E** up, **Q** down), engine sound, analog rev counter + speedometer. Gokart: one CVT.
- Ramps on every map. Fences only stop you when you are on the ground.
- RPG smashes fences and backrooms walls (not the outer fence / wall).
- Backrooms: 10 km maze, only the walls around you are built. First person (sheep: you see your own head).
- Hit / knockback strength is back up by 0.1 (`PHYS` in shared.js).
- Admin: speed buttons -0.1 / +0.1, console `speed <who> +0.1`, `skin <name> <id|all>`.

- **Camera feel**: the camera sways with the sheep's steps (and breathes when standing), cars/gokart get road rumble + body sway.
  G-forces drag the camera like a head on a neck: speeding up pushes it back, braking throws it forward, turning leans it outward,
  landing from a ramp dips it. Stronger in first person, plus a wider FOV at speed.
- **C** = first / third person on every map (saved). **J** = camera sway + G-force on / off (saved).

## Weapons
- **1 NITRO**, **2 GUN** (burst of 10 bullets, 12/s), **3 RPG** (one rocket, big blast).
- Smash a chest at 30 km/h+ to maybe get one of them (weights: nitro 5, gun 3, RPG 1.5).
- The 1-in-1750 PIRATESHOPACCESS token makes all three free (only a cooldown: 6 s / 4 s / 12 s) and unlocks every skin.
