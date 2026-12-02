# LEGO SPIKE Simulator: handoff (2026-10-10)

## Where things live

-   **Repo:** https://github.com/danmartinez78/lego-spike-simulator (fork of
    alexandrehardy/lego-spike-simulator, GPL v2). Work is on `master`.
-   **Image:** every push to `master` runs `.github/workflows/docker.yml`, which
    builds `Dockerfile` and publishes `ghcr.io/danmartinez78/lego-spike-simulator:latest`
    (public package).
-   **Live site and hosting:** the details of the team's own server (address,
    proxy, Cloudflare Access team and policy) are kept out of this public repo,
    in the project's private notes. In general: run the Docker image with
    `/data` on a volume, set `LAN_WRITE_PREFIXES` for the home network, and put
    `/coach`, `/api/admin` and `/mcp` behind Cloudflare Access with
    `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` set (see the README and
    `docs/mcp.md`). Deploy = push the branch to `test` (the test container
    always runs `:test`; README, "Try a branch in a test container"), update the
    test container, then merge to `master`, wait for the Action, and pull the
    new `:latest` on the server.

## Built so far

A reader-facing summary of everything the fork adds is in
`docs/what-this-fork-adds.md`; keep it and the README up to date with new features.

-   `server/server.mjs`: serves the app, the parts library and the shared library
    API (robots `.mpd`, scenes `.spk`, programs `.llsp3` + lesson card `.json`).
    Bundled presets in `presets/` are seeded once each into the library.
-   Shared library (database button); default robot/scene load on open.
-   Realism presets (Ideal / Realistic / Challenging, `?realism=` links) and the
    ▶×5 results window with A vs B comparison.
-   Example programs with lesson cards (book button), coach-only saving.
-   Coach tools page at `/coach` (`src/pages/CoachPage.svelte`), with tabs Lessons,
    Challenges, Programs, Missions, Assignments,
    Students, Robots and maps, and AI assistants: upload, rename,
    download and delete robots, scenes and programs, choose what loads on open,
    mat previews for scenes, and a lesson card form. Roadmap for the next steps
    (class settings, team progress, homework):
    https://claude.ai/code/artifact/97bba12c-7c37-4104-81ae-94fe7e782868
-   Lessons (clipboard button in the code panel): step-by-step activities with a
    Set up button, tick-off steps and an optional check. Stored in
    `library/lessons/*.json`; imported and exported on the coach page as zip
    packages, or written with the New lesson form (live student preview). New
    and imported lessons are drafts (`"draft": true`, hidden from students)
    until a coach presses Publish. Format: `docs/lessons.md`,
    `schemas/lesson-v1.json`; the validation rules live in
    `server/lesson-rules.mjs`, shared by the server and the app. One sample
    lesson ships in `presets/lessons/`.
-   Checks (`src/lib/spike/checks.ts`): stop zone (+ heading), ordered
    waypoints, stay-out zones, follow a line (colour sensor within a corridor
    along a traced path), time limit and block rules, over 5 runs. Lessons draw
    them on the mat in the lesson editor (`CheckEditor.svelte`); students press
    Check my robot, then ▶×5. Challenges use the same engine.
    Runs now record each colour sensor's position and the run time.
-   Agent authoring, no repo needed: `GET /api/lessons/guide` (docs/lessons.md
    plus the live fields with mat sizes and robot starts, robots, programs),
    `GET /api/lessons/schema`, and `POST /api/lessons/check` (validate a
    lesson.json or package, nothing saved). These are public and read-only.
-   MCP server for coaches' AI assistants at `/mcp` (`server/mcp.mjs`, setup and
    tools in `docs/mcp.md`): lesson guide, library listing, check and save
    lessons and challenges as drafts stamped with the coach's identity (`"author"`). Same
    sign-in as `/api/admin`; for people it needs a separate Access app on
    `/mcp` with Managed OAuth, whose AUD is added to `CF_ACCESS_AUD`
    (comma-separated). The coach page's AI assistants tab explains connecting an
    assistant and the package-and-import route for chatbots without MCP. It also sets assignments as
    drafts (`draft` on the assignment; students' `/api/student/homework` skips
    them) and reads progress, and adds robots and fields: `save_field` draws a
    mat from a JSON description (`server/fields.mjs`, format in
    `docs/fields.md`; PNG inside `mat.jpg`, which browsers decode by content)
    into a `.spk` (`server/zip.mjs`). `upload_program` adds an example
    program (`.llsp3`, word blocks only) with its explanation card
    (`<name>.llsp3.json`). Files can go as `content_base64` or, better, through a
    one-time upload link: `start_upload` makes `/api/upload/<token>`
    (`server/uploads.mjs`; one PUT, 15 MB, 10 minutes, kept in memory until a
    tool saves it), and the upload tools take its `upload_id` and return the
    file's `sha256`. `/api/upload` must stay outside Cloudflare Access; the
    random token is the key. Which robots, fields and programs an assistant
    added is in `LIBRARY_DIR/.assistant-files.json` (`server/authors.mjs`).
-   Students (coach page, Students tab): paste names, each gets a random code
    (`WORD-WORD-NN`); print cut-out code cards, copy one
    student's link, or export a CSV for a mail merge. Stored in plain text in
    `/data/team/roster.json` (`server/team.mjs`). Students sign in with the
    Sign in button in the code panel or a `/#code=...` link; `/api/student` is
    deliberately outside Cloudflare Access and limits wrong codes to 10 per
    address per 10 minutes.
-   Assignments (coach page, Assignments tab; called homework in the code, files
    and API paths): pick lessons, an optional due date and an optional `type`,
    `practice` or `prep` (prep for next meeting), shown to students as a badge;
    no type means no badge. Students see them at the top of their Lessons window. Signed-in students'
    ticked steps, check results and challenge results sync to `/data/team/students/<id>/progress.json`
    (newer lesson wins, challenge results only improve), and Hand in saves the
    current program as `students/<id>/programs/<lesson>.llsp3`. The coach grid
    shows each student's status per lesson with a download link for the program.
    Signing out clears the browser's copy of the progress. Code: `server/homework.mjs`,
    `src/lib/homework.ts`, `AssignmentsPanel.svelte`. The MCP tools are
    `list_assignments`, `save_assignment` and `delete_assignment`; the old
    `*_homework` names still work as aliases. An assignment with `checkFirst`
    blocks hand-in (server and app) until the lesson's check has passed, for
    lessons that have a check.
-   Programs tab = the public program catalog (`library/programs`). A program is
    in the students' Examples window only when its card exists and isn't
    `"hidden": true` (`isExample()` in `src/lib/library.ts`); lessons and
    challenges can load any catalog program. Everything in `/api/library` is
    public, so team code never goes there.
-   Team missions (coach page Missions tab, Missions button for signed-in
    students; `docs/missions.md`): stored in `TEAM_DIR/missions/<id>/`
    (`mission.json`, `versions.json`, `versions/<id>.llsp3`) by
    `server/missions.mjs`, served on `/api/student/missions` (needs a valid
    `X-Student-Code`) and `/api/admin/missions`. Versions are append-only for
    students, who may also set the robot start (`PUT /api/student/missions/<id>/start`); coaches mark `current` ("Use at competition"; coaches signed in to the coach page also use the simulator's Missions window), download, and delete.
    Removing a student relabels their versions "A former teammate". MCP tools:
    `list_missions`, `save_mission`, `add_mission_version`,
    `get_mission_version`. The robot model still doesn't match the team's real
    robot, so a version that works in the sim needs checking on the robot.
-   Mission planning map (`MissionMapDialog.svelte`, `src/lib/plans.ts`,
    `server/plans.mjs`; button at the bottom of the Missions window): pins and
    trips in mm from the mat's center, stored as `TEAM_DIR/plans/<id>.json` on
    `/api/student/plans` and `/api/admin/plans`. Anyone on the team can add,
    change and delete maps, except that a coach can set `locked`: the server then
    refuses students' PUT and DELETE (403), and the window offers students
    **Save as a new map** (a copy, unlocked) instead. Only the admin API sets
    `locked`. Mission labels are placed by `layoutLabels()` in `src/lib/plans.ts`
    (spots around the pin, nearest first, avoiding labels, pins, trip lines and
    the edges; leader line when far), or at a dragged `pin.labelAt` (`{dx, dz}`,
    mm from the pin to the label's center). Trip names are labeled the same way
    from the trip's first point (`trip.labelAt`), or listed in a key under the
    map when the plan's `tripKey` is true. Print opens a new window with a 2600 px picture of
    the map and a legend (`@page` landscape). A trip "visits" a pin when a point
    is within 150 mm; clicking a pin while drawing a trip snaps to it. No MCP
    tools yet; a later idea is drawing the path the simulated robot drove.
-   Before going public (pre-release): `/api/admin` refuses writes whose
    `Origin` is another site (it compares with `Host` or `X-Forwarded-Host`, so
    the proxy must pass the original host); drafts are left out of the public
    `/api/library` and a draft file returns 404 unless a coach asks; static files
    carry an ETag so browsers revalidate the 2.5 MB page instead of downloading
    it again. The Students tab has Download backup (`GET /api/admin/backup`, a
    zip of `team/` and `library/`; to restore, unzip it into `/data`) and New
    codes for everyone (`POST /api/admin/roster/codes`), and asks before adding
    names that look like full surnames. The guide's About tab has a privacy note.
-   Team settings (coach page, Team settings tab; `server/settings.mjs`,
    `src/lib/settings.ts`, `TEAM_DIR/settings.json`, public at `GET /api/settings`):
    what AI assistants see (`aiStudentNames`: `stats`, the default, gives
    `list_assignments` per-lesson statistics only; `names` adds each student's
    name and progress), automatic sign-out on shared computers
    (`signOutAfterMinutes`, tracked in localStorage `spike-sim-last-active`),
    team name, a copyable note for families, and Remove all
    students (`DELETE /api/admin/roster`). Optional env `HEAD_COACHES`
    (comma-separated emails) limits who can change them; unset, any coach can.
    The privacy notice is at `/privacy` (`src/pages/PrivacyPage.svelte`), linked
    from the welcome screen and the guide. Server logs name students by id, not name.
-   The code panel autosaves the program in the browser (`src/lib/blockly/autosave.ts`,
    localStorage key `spike-sim-program`) and restores it on the next visit.
-   Welcome screen, guide (? button) with block reference, About/credits.
-   Block help: hover tooltips, right-click "Explain this block".
-   Sensor graph, measure/route tool, top-down Place view.
-   Practice fields, "Driving Base 3 with distance sensor" robot.
-   Challenges (Challenges button in the code panel): goal, field, check and
    hints, auto-checked over 5 runs. Stored in `library/challenges/<id>.json`
    (the id is the file name, which lessons' `"challenge"` and students'
    progress refer to); 8 ship in `presets/challenges/` and are seeded once.
    Coaches make, edit, publish, import and delete them on the coach page's
    Challenges tab (`ChallengeEditor.svelte`, same mat CheckEditor as lessons);
    drafts are hidden from students. Format: `docs/lessons.md#challenges`,
    `schemas/challenge-v1.json`, rules in `server/lesson-rules.mjs`
    (`challengeProblems`), `POST /api/challenges/check`. App side:
    `src/lib/spike/challenges.ts` (falls back to the presets with no server).
-   Generators: `tools/examples/` (examples, fields, scenes, challenge
    solutions), `tools/robots/make_db3d.py`, `tools/robots/make_db3_arm.py`
    (Driving Base 3 with arm or hook: medium motor on F on top of the hub, arm built
    from plain quads in the file, since the cloud sandbox can't download the
    LDraw library).
-   Bumping and arms: after each 1 ms step `VM.step` calls `turnParts` (each
    `!SPIKE_ROTATES` part's angle = its motor's `Motor.turned` x ratio, kept in
    `scene.robot.partAngles`; a part whose box would go below the mat, or (bumping on)
    into a wall or object (`partHits`), stops where it touches, and `stallMotor` takes the lost degrees off its motor) and `collide` (`Collisions.solve`, only when the
    Settings toggle `boundaryStore.solid` is on at Run). The robot is the
    chassis box plus one box per brick of each arm (`MovingPart.boxes`: one
    per `.dat` part and one per file's own geometry, so a hook can pull); table walls are 50 mm high, objects use
    their compiled bbox; anchored objects push the robot back at the contact
    point (position-based, so it turns and squares up, and `hub.yaw` follows);
    loose blocks (`anchored: false`) are pushed, and once stuck against
    something they stop the robot. Pairs overlapping at the start are ignored
    until they separate. `ScenePreview` compiles the robot as a chassis plus
    each moving part (`compileRobotParts`, same recenter as the whole robot)
    and `drawRobot` draws them in the main and sensor views. Format:
    `docs/robots.md`. Checks: "Bumping" and "Arms" sections of
    `tools/physics/validate.ts`. Demo: example 9 "Arm and walls" on
    "Practice - arm and walls" (walls 4 bricks high, below the raised arm's
    56 mm; a taller wall catches the off-center arm and spins the robot) and
    example 10 "Hook and pull" on "Practice - hook and pull" with
    `DrivingBase3 with hook.mpd` (hook stops at the mat at about 18 degrees,
    beam 38 mm up; the block is turned 90 degrees so its 48 mm side fits
    between the hook and the chassis).

## Known limitations

-   Collisions are boxes seen from above (`src/lib/spike/collide.ts`): no
    mission models, nothing lifted or tipped, blocks slide without turning. Tilt/gesture sensors aren't
    simulated; acceleration/stop-method blocks are ignored.
-   No robot builder in the site (build in BrickLink Studio / LeoCAD, load .io/.mpd).
-   Progress on lessons and challenges is per browser unless the student signs in.
-   The BIOGLOW wireframe in the live library is FIRST material (site only, not in the repo).

## Open items

-   Feedback from Pete's assistant: the native `confirm()`/`alert()` popups are
    replaced by an in-app dialog (`src/lib/confirm.ts`, `ConfirmDialog.svelte`) and
    both toolbars show text labels (`ToolButton.svelte`). Still open: the 3D mat
    rendering report (needs details of what looked wrong, and the LDraw library,
    which the cloud sandbox can't download).
-   Colour BIOGLOW mat: the preset `presets/scenes/BIOGLOW - colour mat.spk`,
    cut from a screenshot Pete sent. The first version kept the dark table
    strips at both ends, so its picture was squeezed sideways and planning map
    pins didn't line up with the BIOGLOW wireframe. It is now cropped to the
    inner yellow dashed lines (the field edge) and stretched to 2360 x 1140 mm,
    checked against the wireframe (bars, launch arcs and mission squares line
    up); the robot start moved to x = -928 to stay in the left launch area.
    Still low resolution: swap in the real mat file if one arrives.
-   Fixing a preset that already shipped: list the old file's sha256 under its
    `kind/name` in `presets/replaced.json`. On start the server replaces the
    library's copy only while it is still exactly that old file, so a coach's
    own changes are kept (`refreshPreset` in `server/server.mjs`).
-   Link sharing of programs was discussed and deferred.

## Testing notes

-   The in-app browser can't render the colour sensor while hidden; use a
    separate headless Chrome (`--headless=new --use-angle=swiftshader`) driven
    over CDP against a local `node server/server.mjs`.
-   `npm run physics` (`tools/physics/`) runs the VM headless and checks Ideal
    rollouts against hand-worked geometry, the Realistic/Challenging spread, and
    the colour sensor examples on a drawn mat. Run it after touching `vm.ts` or
    `realism.ts`.
-   Sensors are read from `VM.step` every 10 ms of simulated time through
    `Hub.addSensorSampler`; the sensor components register themselves. Depth
    is packed into red and green (`WebGL.depthAt`), so read it through that.
