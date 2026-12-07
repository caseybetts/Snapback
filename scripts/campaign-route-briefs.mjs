// R01–R35 schedules retained as trajectory references for current-campaign route generation.
const upperRecording = [["E", 43], ["N", 64], ["I", 373], ["W", 43], ["S", 128, true]];
// Schedules verified independently by the unit room-route fixtures.
export const baselineCampaign = [
  ["The Crossing", [...upperRecording, ["I", 276], ["E", 64], ["N", 64]]],
  ["Return Route", [["E", 107], ["N", 75], ["W", 53], ["I", 220], ["W", 53], ["S", 128], ["W", 12, true], ["E", 140], ["N", 53]]],
  ["Double Lock", [...upperRecording, ["E", 43], ["N", 21], ["I", 365], ["W", 43], ["S", 21, true], ["E", 64], ["N", 64]]],
  ["Relay Lab", [["E", 64], ["N", 64], ["S", 64]]],
  ["Service Tunnel", [["E", 64], ["N", 64], ["E", 64], ["S", 128], ["W", 128, true], ["N", 128], ["E", 149], ["S", 64]]],
  ["Test Span", [["E", 214], ["S", 64], ["W", 214, true], ["N", 85], ["E", 182], ["I", 326], ["E", 53], ["S", 21]]],
  ["Load Test", [["N", 21], ["E", 213], ["N", 43], ["I", 240], ["S", 128], ["W", 213, true],
    ["N", 43], ["E", 184], ["I", 75], ["E", 51], ["N", 21]]],
  ["Pulse Chamber", [["E", 175]]],
  ["Phase Shift", [...upperRecording, ["E", 64], ["N", 64]]],
  ["Final Experiment", [["N", 21], ["E", 64], ["N", 43], ["W", 21], ["E", 21], ["S", 64],
    ["E", 64], ["N", 21], ["E", 85], ["N", 43], ["I", 240], ["S", 128],
    ["W", 85], ["N", 64], ["W", 128], ["S", 64, true], ["N", 64], ["E", 128], ["S", 21], ["E", 54], ["I", 97], ["E", 46], ["N", 21]]],
];

