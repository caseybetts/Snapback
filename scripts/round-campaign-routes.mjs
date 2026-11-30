// Authored R35 expansion-room route schedules (UnitDesign.md U03.4).
// Tuples are [direction, numberOfTicks, pressActionOnLastTick].  This module
// intentionally lives under scripts so node --test does not discover it.

export const expansionRoutes = Object.freeze({
  "power-up": Object.freeze({ rewindTicks: 720, courier: Object.freeze([["E",43],["I",1,true],["E",96],["I",1,true],["E",160],["S",27]]), checkpoints: Object.freeze({ pickupTick:44, installTick:141, exitTick:328 }) }),
  "matching-circuit": Object.freeze({ rewindTicks: 720, courier: Object.freeze([["N",64],["E",21],["I",1,true],["E",107],["S",21],["I",1,true],["W",107],["S",107],["I",1,true],["E",107],["N",21],["I",1,true],["N",43],["E",155]]), checkpoints: Object.freeze({ installOneTick:215, installTwoTick:559, exitTick:757 }) }),
  // UnitDesign's exact starting Handoff schedule: drop at 180, hold plate
  // through 440, activate at 600, then pick up at 237 on the new branch.
  handoff: Object.freeze({
    rewindTicks: 720,
    courier: Object.freeze([
      ["E", 80], ["I", 20, true], ["E", 48], ["S", 21], ["I", 11, true],
      ["S", 85], ["I", 175], ["S", 22], ["W", 128], ["I", 10, true],
    ]),
    liveAfterRewind: Object.freeze([
      ["N", 64], ["E", 160], ["N", 43], ["I", 57], ["W", 32], ["I", 1, true],
      ["E", 149], ["I", 1, true], ["E", 49],
    ]),
    checkpoints: Object.freeze({ dropTick: 180, plateThroughTick: 440, activateTick: 600, destinationTick: -120, pickupTick: 237, installTick: 387, exitTick: 436 }),
  }),
  "return-service": Object.freeze({ rewindTicks: 840, courier: Object.freeze([["N",64],["E",21],["I",1,true],["E",128],["S",43],["I",1,true],["S",21],["E",128],["S",64],["I",170],["N",64],["W",85],["S",64],["W",192],["I",1,true]]), liveAfterRewind: Object.freeze([["N",64],["E",326]]), checkpoints: Object.freeze({ installTick:258, activateTick:1047, destinationTick:207, exitTick:597 }) }),
  "power-and-pressure": Object.freeze({ rewindTicks: 840, courier: Object.freeze([["E",43],["I",1,true],["E",85],["I",1,true],["E",128],["S",85],["I",316],["N",85],["W",256],["S",64],["I",1,true]]), liveAfterRewind: Object.freeze([["N",64],["E",326]]), checkpoints: Object.freeze({ installTick:130, activateTick:1065, destinationTick:225, exitTick:615 }) }),
  "timed-delivery": Object.freeze({ rewindTicks: 720, courier: Object.freeze([["E",43],["I",1,true],["E",107],["I",209],["E",69],["I",1,true],["S",85],["W",149],["N",150]]), checkpoints: Object.freeze({ installTick:430, exitTick:814 }) }),
  "bridge-relay": Object.freeze({
    rewindTicks: 1320,
    courier: Object.freeze([["E", 43], ["I", 1, true], ["N", 27], ["E", 117], ["I", 100], ["E", 32], ["S", 92], ["I", 1, true], ["N", 64], ["E", 64], ["N", 64], ["I", 240], ["S", 64], ["W", 64], ["S", 75], ["W", 192], ["N", 11], ["I", 1, true]]),
    liveAfterRewind: Object.freeze([["N", 44], ["E", 139], ["I", 62], ["E", 21], ["I", 60], ["E", 42], ["I", 300], ["N", 20], ["E", 124]]),
    checkpoints: Object.freeze({ activateTick: 1252, destinationTick: -68, bridgeOverlap: [198, 258], installTick: 413, plateTick: 600, exitTick: 744 }),
  }),
  "two-deliveries": Object.freeze({
    rewindTicks: 1200,
    courierOne: Object.freeze([
      ["N", 107], ["E", 21], ["I", 1, true], ["E", 192], ["S", 64], ["I", 1, true],
      ["N", 64], ["W", 21], ["I", 300], ["W", 192], ["S", 171], ["I", 1, true],
    ]),
    courierTwo: Object.freeze([
      ["S", 43], ["E", 21], ["I", 1, true], ["E", 192], ["N", 64], ["I", 1, true],
      ["S", 64], ["W", 21], ["I", 359], ["W", 192], ["N", 43], ["I", 1, true],
    ]),
    liveAfterRewind: Object.freeze([["N", 64], ["E", 245], ["I", 450], ["E", 124]]),
    checkpoints: Object.freeze({ northInstallTick: 386, southInstallTick: 257, firstDestinationTick: -65,
      secondDestinationTick: -263, exitTick: 620 }),
  }),
  "keep-the-route-clear": Object.freeze({
    rewindTicks: 960,
    courier: Object.freeze([
      ["N", 64], ["E", 21], ["I", 1, true], ["S", 21], ["E", 107], ["I", 1, true], ["E", 80],
      ["N", 21], ["I", 250], ["S", 21], ["W", 208], ["S", 128], ["I", 1, true],
    ]),
    liveAfterRewind: Object.freeze([["E", 149], ["N", 90], ["I", 13], ["N", 38], ["E", 70], ["S", 43], ["E", 107]]),
    checkpoints: Object.freeze({ installTick: 215, activateTick: 924, destinationTick: -36, exitTick: 474 }),
  }),
  "last-light": Object.freeze({
    rewindTicks: 1080,
    courier: Object.freeze([
      ["E", 80], ["I", 20, true], ["E", 48], ["S", 21], ["I", 11, true], ["S", 85],
      ["I", 544], ["S", 22], ["W", 128], ["I", 1, true],
    ]),
    liveAfterRewind: Object.freeze([
      ["N", 64], ["E", 160], ["N", 43], ["I", 57], ["W", 32], ["I", 1, true], ["E", 128], ["I", 1, true],
      ["I", 154], ["E", 65], ["I", 45], ["E", 54],
    ]),
    checkpoints: Object.freeze({ activateTick: 960, destinationTick: -120, pickupTick: 237, installTick: 366, exitTick: 684 }),
  }),
});

export const expansionRoomIds = Object.freeze(Object.keys(expansionRoutes));

