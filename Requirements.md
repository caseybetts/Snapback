# Requirements
- **R01** Two dimentional closed room layout
- **R02** Top-down view
- **R03** Each room/level has a challenge
- **R04** Challenges get increasingly complex and challenging
- **R05** Player controls a small person avatar
- **R06** Player can move avatar in any cardinal direction using arrow keys
- **R07** Avatar can have simple interactions with the environment
- **R08** Each room has one "time machine" that is a box the avatar can step into
- **R09** The "time machine" will send the player back in time a certian number of seconds
- **R10** When a player goes back in time they see their old self acting out exactly what they just actually did starting with a however many seconds ago the time machine sent them back
- **R11** The "old self" must act exactly the way the player did the first time, like a recording
- **R12** Multiple trips back in time result in multiple versions of the player
- **R13** The player only controls the most recent version of their avatar
- **R14** The controlled avatar wins immediately upon reaching the room exit. Later events in unfinished recordings cannot undo the win. Revisit this rule after playtesting if needed.
- **R15** Each time machine has a fixed, visible rewind duration. Activating the machine restores the room to its state that many seconds earlier while the controlled avatar remains in the time machine. Rewinds can land before mission start, and the player can move and rewind again during that time. Each version created by a rewind appears inside the machine at its own historical arrival time. The original avatar enters at mission time zero.
- **R16** If a previous version avatar is blocked from following their exact path the player loses and must replay the room. This maintains the 'rules of timetravel'; if you break the timeline you cease to exist. This adds another level of complexity because you must account not only for what you must do, but how your past self or selves will need to move. A direct collision between avatar versions breaks the timeline. Allow slight grazing so that steering precision is not the main challenge.
- **R17** Rewinding preserves earlier recordings and adds the run just completed. Each past self appears and acts at its original times on the room clock, then disappears when its recording reaches the machine. Only the controlled avatar can activate the machine or finish the room.
- **R18** The player presses an action key while inside the machine to activate it. Before activation, show how far back the player will go. Afterward, make the controlled avatar recognizable at a glance, even where several selves overlap.
- **R19** Let the player restart the room immediately with one key. Restarting clears every recording and restores the room to its initial state.
- **R20** The first room that requires a replay should be solvable with one past self, one plate, and one door, with enough time to walk through comfortably. Introduce a puzzle that needs two past selves only after the player has learned how one behaves.
- **R21** Allow the room to turn out differently wherever that movement and those actions are still possible. In other words, the room doesn't need to follow an exact recording, only the avatars.
- **R22** In case of a collision, freeze the room, highlight the past self and what blocked it, and accept the restart key immediately. With several recordings active, seeing which path was broken is essential to solving the next attempt.
- **R23** The first playable build runs in a desktop browser with keyboard controls.
- **R24** If the controlling plates are released while any live or recorded avatar occupies an open intermediate door, the door stays open until the doorway is empty. If a recorded avatar reaches a door that has already closed and cannot follow its path, the timeline breaks.

## Post-Demo New Requirements

- **R25** Use a retro time laboratory as the initial art direction. Give the avatar, time machine, plates, and doors recognizable artwork. Use The Crossing as the first visual review scene so the look can evolve from feedback. Players must still be able to identify the controlled avatar and see what blocked a replay (R18, R22).
- **R26** Provide ten playable levels in total, including The Crossing and Double Lock. Arrange them according to the difficulty progression and replay teaching sequence in R04 and R20.
- **R27** Introduce at least four distinct new puzzle mechanics across the levels, in addition to all mechanics and objects in the first playable build. Each must give the player a different puzzle interaction or obstacle to reason about. Reusing an existing object in a different layout or changing its artwork does not count toward the four.
- **R28** Use the faster movement speed from the revised version of The Crossing in every room, including Double Lock. The reference speed is 12 world units per tick at 60 simulation ticks per second.
- **R29** The built game must be shareable as a static GitHub Pages project site. From a URL under the repository path, a player must be able to load the game and its assets and play all ten rooms using a desktop browser and keyboard. Compatibility can be verified by serving the build under an equivalent repository path. The project owner handles Pages setup and publication.

## Post First Playtest
- Player must be able to restart from the current room and not have to repay the entier game. In the future this may change to checkpoint levels, but for now each room is a checkpoint.
- Number of seconds the time machine sends you back should be clearly visible on the time machine. It can take up nearly all the space on it.
- Space can be a general interaction button so that it can still activate the time machine, but also be use to interact with objects.
- The destination field in the sidebar can be removed.
- Must add objects that can be picked up and used in the puzzles
- Must have at least 10 more levels added for a total of 20 levels. These must be good puzzles. It's ok to have fewer than 20 if unable to come up with a good playable design. 

## Post Second Playtest
- **R36** Must have the option to use W/A/S/D for movement. Both arrows and WASD keys should be active by default and not need any action by the player to use.
- **R37** Avatar should have the ability to move diagonally.
- **R38** Should be mobile friendly and use the most common/accepted method for avatar movement on mobile devices.
- **R39** Enerance and Exit need to be on the edges of the map. Upon exit the avatar should move off the screen then the round is over. Upon enterance the avatar should be seen entering through the door at the start of the round. Avatar should stop as soon as his entire body is on the map (or a few pixels in). Enterance animation should less than .5 seconds.
- **R40** Must have one level with a "wet paint" feature. This is a spot on the ground of 'wet paint' and when the avatar walks into it his wet paint value is 100%. Once he leaves the spot he will leave tracks wherever he walks. Each step (or square) that leaves paint will decrease his paint value by 1%. When his paint value reaches 0% he no longer will leave footprints.
- **R41** Avatar should move 50% faster than they currently do.

## Post Third Playtest
- **R42** Must be more levels with paint
- **R43** Must have a level selection grid so that the player may select their level. Levels will start as locked until adjacent levels are passed, however, for testing purposes levels can all be unlocked. They should visually be locked or unlocked, but for now I can click on any one and play it.
- **R44** Time machine must be easier to activate. I find that I seem to be visually inside the time machine, but I'm not within the activation area. The activation area should be expanded to work when the avatar is halfway inside the visual area of the box. There should also be a visual indicator of the avatar being in the activation area like the time machine glowing or changing color or something similar.
- **R45** Levels should have numer identifiers
- **R46** When time machine is activated the entire map should flash in a smooth way to indicate that the avatar has traveled back in time.
- **R47** Must have some levels where the time machine is in a different location and include some levels where time machine is behind a wall or bridge.
- **R48** Include a new feature of an object-only time machine that the avatar can put in the object and have it travel back in time. This could potentially be use to double up objects which is good, but maybe have a cooldown on that time machine so that not too many objects can be created.
- **R49** Entrance and exit should not be shapes on the map, they should be holes or gaps in the wall that the avatar can pass through.

## Post Fourth Playtest
- **R50** Need to retest the mobile functionality. Currently not working.
- **R51** Must have a clock at the top. Not too big, but clearly visible. The round starts at 00:00. Clock format is mm:ss. Clock will go negative for times earlier than 00:00. Clock must represent the time that the current avatar is experiencing.
- **R52** Code must have as simple way as possible to create and edit levels. This can all be done within the code, but I want a way for a human coder to be able to make edits to levels if needed.
- **R53** The game must have levels with a pit feature where the avatar will fall in and die if entered.
- **R54** The game must have a moving platform feature. Some of the platforms can be turned on or off. This should lead to a mechanic of needing to turn on a platform then go back in time in order to get on the platform. The avatar should be able to get on the platform and ride them. If they get off the platform when it is not within a few pixels of being adjacent to floor then the avatar falls and dies.
- **R55** The time machine does not need to require empty hands to activate. So you should be able to take objects back in time if you are holding them while the time machine is activated.
- **R56** The object time machine is not needed any longer. Instead it should be an object portal. The avatar can put the object in one portal and it will appear out another portal.

## Post Fifth Playtest
- **R57** New Feature: a 'switch door'. This is a set of two or more doors with one open and one or more closed (or vice versa). A when a switch is pressed the doors will toggle their open/closed status.
- **R58** Playtest finding: spacebar is not functional until the player clicks within the game map. This is an extra step that should not be needed. After a player selects a level the Levels button is still selected and the spacebar clicks it. There must be a smooth transistion between choosing a level and playing.
- **R59** Paint footprints must fade after about 5 seconds.
- **R60** New Feature: time traveling paint. This is a different kind of paint that will time travel back in time when it comes into contact with a certain kind of floor. The avatar will 'pick up' the paint with his shoes and leave footprints, just like the current paint, but if the avatar is walking on a new kind of floor surface the paint dissapers after a half second because it has travelled to the past. The new surface will have a number on it somewhere that tells how far back in time it will send the paint. Just like the other paint it will fade in about 5 seconds. The gameplay purpose of this paint is to visually help the player avoid running into his past self by knowing where the past self will be walking. (If there is a better idea to accomplish this player aid, please let me know)

## Reciprocal door teamwork

The human selected both concepts, with After You first, and requested the V-model design phase for the new door behavior. R57–R60 above retain their separate backlog status.

- **R61** Add a middle door that starts open, closes when an avatar passes through the first door, and opens again while the return plate is held. On the solo recording, nobody goes through the first door, so the original avatar can finish its route to the machine. After the rewind, the future avatar going through the first door creates the problem they must solve for their partner. Preserve safe doorway occupancy and deterministic rewind and replay.
- **R62** Build After You before Hold That Thought for playtesting. In both, the first avatar opens a door for the future avatar, then continues to open a second door for it. The future avatar must open the intervening door for the first avatar. Teach a visible, repeatable leapfrog exchange that the player can eventually perform quickly as a sub-puzzle in later rooms. After You introduces the exchange with generous timing. Hold That Thought teaches the player to wait until their partner clears the middle door before leaving the return plate.
