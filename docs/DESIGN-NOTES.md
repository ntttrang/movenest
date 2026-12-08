# Design notes: inspiration mapping

Gameplay *mechanics* (catch, dodge, freeze, squat, hold a pose) were inspired by [Fire Motion](https://devpost.com/software/fire-motion), a Devpost hackathon project for Fire TV. MoveNest is an independent, from-scratch browser implementation: original TypeScript, original catalog names (Nest Party, Breathe & Bend, Nest Gym, Rooftop Rush, Comet Patrol, …), original cast (Kip, Pia, Tock, Chef Bao), procedurally generated vector art, and its own AWS + Bedrock backend. Fire TV / Vega / Unity / Android companion apps are out of scope.

This table is a design notebook — how MoveNest named and shipped each idea — not a claim of equivalence or a product comparison. The historical phase plan that drove the build lives in [ROADMAP-PARITY.md](./ROADMAP-PARITY.md).

| Inspiration (mechanic) | MoveNest name | Primitive / approach | Status |
| --- | --- | --- | --- |
| Party Match (2P random 9-game run) | **Nest Party** — seeded 3 / 5 rounds from the focused five; marathon gated | Party sequencer | shipped |
| Single minigames | **Party Picks** | Same modules | shipped |
| Catch in a held basket | **Dumpling Catch** | `handsSpan` | visible |
| Pop with a head “beak” | **Jelly Bonk** | `headCollider` | visible |
| Dance / freeze | **Statue Stop** | `motionEnergy` + `stillness` | visible |
| Squat-timed drop | **Rain Maker** | `hipDrop` / `shoulderDrop` | hidden |
| Duck-timed stack | **Pancake Stack** | `duckJump` | hidden |
| Arm-flap race | **Dragon Paddle** | `armPump` | visible |
| Keep object away from pests | **Lantern Keeper** | `handsSpan` + homing | hidden |
| Grab the called object | **Chef's Order** | `reach` | hidden |
| Head-dodge obstacles | **UFO Weave** | `headCollider` + `lateral` + `duckJump` | hidden |
| (MoveNest originals) | **Touch Targets**, **Duck & Jump** | party bonus pool | hidden |
| Step-to-aim / jog-to-reload | **Comet Patrol** | `lateral` + `jogInPlace` | hidden |
| 2P 3D race, AI empty lane | **Rooftop Rush** | `duckJump`; Three.js lazy; Tock AI | visible |
| Fit Coach exercises ×10 | **Nest Gym** — visible singles Squat / Jumping Jack / High Knees; circuits Wake-Up Five + Family Circuit | counters + form rules | focused |
| Fit Coach workouts ×5 | Wake-Up Five + Family Circuit visible; Leg Day Lite / Cardio Burst / Core Builder hidden | workout runner | focused |
| One cue at a time | **Cue arbiter** | priority + debounce | shipped |
| Yoga flow (many poses / sessions) | **Breathe & Bend** — visible sessions Little Tree / Sunrise Stretch / Moon Breath; poses Mountain / Tree / Chair / Warrior II / Goddess | `segmentMatch` | focused |
| Part-by-part outline | Ghost outline | renderer `outline()` | shipped |
| Mirror / side invariance | Pose + mirror evaluation | `segmentMatch` | shipped |
| Breathing / meditation | **Moon Breath** visible; **Starlight Rest** hidden | timer + stillness | focused |
| Carousel home | Games / Workouts home | `InputRouter` | shipped |
| Framing / onboarding | **Ready Check** | `framing` | shipped |
| Torso-length normalization | Body frame in `L` | `hipDrop` / `shoulderDrop` fallback | shipped |
| Phone as camera | **Phone Cam** | WebRTC + HTTP pairing | shipped |

**Focused catalog.** Menus show a quality subset. Hidden entries keep their modules and tests; flip `hidden` on the catalog entry (or open with `?showHidden=1`) to bring them back. Hidden exercises/poses still run as steps inside visible circuits and sessions.

Cast and art direction (original): Kip / Pia player blobs, Tock the referee, Chef Bao, Mid-Autumn / lantern flavor, all procedural canvas vectors — see [ROADMAP-PARITY.md §2.2](./ROADMAP-PARITY.md#22-movenest-cast-and-art-direction-original).

**Sourcing note.** The Fire Motion Devpost page describes four mechanics that MoveNest adapted as Dumpling Catch, Jelly Bonk, Statue Stop, and Pancake Stack. The mechanics behind Rain Maker, Dragon Paddle, Lantern Keeper, Chef's Order, and UFO Weave were inferred from a demo-video review and were not independently verified from this environment — the MoveNest designs depend only on the generic mechanic, so a correction would rename a row, not the architecture. Details: [ROADMAP-PARITY.md §2.1](./ROADMAP-PARITY.md#21-source-of-truth-for-the-inventory).
