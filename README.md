# CrazyCatToll3D
CrazyCattle but multiplayer

## v6
- **Accounts**: name + optional password on the title screen. Set a password once and nobody else can use your name or skins.
  Unlocked skins and your chosen skin are saved on the server in `accounts.json` (old `skins.json` is moved over automatically).
  A name that is already in the game can't be used twice. Forgot a password? Server console: `resetpw <name>`.
- **Vote**: first the map (10 s), then the mode (10 s). Once everyone voted it jumps to 2 s. Backrooms = CLASSIC or TAG only.
- **BOMB TAG**: one bomb, 60 s fuse. When it goes off the holder gets +1 BOOM and is out for 10 s, then respawns. Fewest booms wins.
- **Backrooms**: everyone drives a (black) gokart, whatever skin they picked. Wider corridors (11 m), no ramps.
  Bots: 1 player = 2 bots, 2 players = 1 bot, 3+ players = no bots (other maps unchanged).
- **PIRATESHOPACCESS token** found in a chest is **permanent**, saved to your name (big reveal animation). The admin `pirate` toggle stays temporary.
  Server console: `token <name> [off]` gives / takes the permanent one.
- **Engines**: flywheel (revs build up and drop over ~1 s, no instant redline), bang rev limiter (racecar 120 per minute, 599 faster, gokart fastest),
  lower gokart / 599 sound, turbo whistle + blow-off on the racecar. Racecar and gokart are bare tube frames, no panels.
- Gokarts are easier to tip over (tip resistance .72) and other players are solid on your own screen too (no more driving through / over them).
- Phones: rev counter + speedometer at the bottom, between the buttons.
- **Cars**: MX5 replaced by the **RACECAR** (open wheel, faster than the 599). The 599 is now the **599XX EVO**.
  Manual gearbox: cars R + 6 gears, gokart R + 3 gears (**E** up, **Q** down, R is below 1st). **C** or **K** = clutch (no drive, engine revs free).
  In cars and the gokart **S only brakes**; to back up, shift into R and press **W**. Sheep still walk backwards with S.
  New engine sounds: V12 howl (599XX EVO), V10 scream (racecar), single cylinder (gokart), exhaust pops when you lift off.
- **Chest skin odds** (per chest, only skins you don't have): gokart 1 in 50, sheep skins 1 in 100, cars 1 in 200.
- **Settings menu** (title screen / Esc): field of view, first-person FOV, camera wobble, engine volume, first person on/off.
- **Camera**: gentle sway + G-force drag (none sideways in third person), higher camera behind the cars, higher eye in
  first person so you can see over the steering wheel, lower gokart camera. **F** = first / third person, **J** = wobble on/off.

## v5
- **V** = vote to skip the round. 1-4 players: 3 yes (or everyone, if fewer than 3 are online). 5+ players: players-2.
- **CLASSIC**: tip them over, last one standing (storm, drones, items as before).
- **TAG**: 2-4 sheep = 1 tagger, 5-6 = 2, 7-8 = 3 ... Caught = you become a tagger. Whoever catches the last runner becomes the PREY
  (2x speed, 1.5x accel), everyone else freezes 5 s and then has .8x speed / 1.2x accel. Catch the prey = taggers win, prey survives 2 min = prey wins.
  3 min limit for the first part (runners win if time runs out). Taggers 1.5-2 km away from everyone slowly go blind.
- Tipping over never kills you in the tag modes (you just get back up after 1 s).
- **Skins** (B, also on the title screen and during the vote): white / black / gold sheep, gokart, racecar, 599XX EVO.
  The PIRATESHOPACCESS token unlocks all. Change skin until 20 s after GO.
- Gokart: speed 1.5, accel 2, brake 3, tip resistance .72. 599XX EVO: speed 2, accel 1.7, brake 2.8, resistance .7.
  Racecar: speed 2.4, accel 2.1, brake 3.3, resistance .75. Sheep: 1 / 1 / 1, .6.
- Ramps on every map. Fences only stop you when you are on the ground.
- RPG smashes fences and backrooms walls (not the outer fence / wall).
- Backrooms: 10 km maze, only the walls around you are built. First person.
- Admin: speed buttons -0.1 / +0.1, console `speed <who> +0.1`, `skin <name> <id|all>` (ids: white black gold kart rc f599).

## Weapons
- **1 NITRO**, **2 GUN** (burst of 10 bullets, 12/s), **3 RPG** (one rocket, big blast).
- Smash a chest at 30 km/h+ to maybe get one of them (weights: nitro 5, gun 3, RPG 1.5).
- The 1-in-1750 PIRATESHOPACCESS token makes all three free (only a cooldown: 6 s / 4 s / 12 s) and unlocks every skin.
