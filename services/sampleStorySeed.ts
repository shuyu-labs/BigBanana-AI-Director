import { ScriptData, Shot } from "../core/types";

export const MOCK_SCRIPT: ScriptData = {
  title: "Glass Harbor",
  genre: "Mystery Drama",
  logline: "After a lighthouse blackout, a maritime archivist uncovers a coded distress pattern hidden inside the harbor sirens.",
  characters: [
    {
      id: "c1",
      name: "Lin Yue",
      gender: "Female",
      age: "29",
      personality: "Observant, restrained, quietly stubborn",
      visualPrompt:
        "Maritime archivist in a weatherproof navy coat, carrying a brass notebook tube, wind-tossed short hair, dawn fog rolling across a cold harbor, subdued cinematic palette",
      variations: [],
    },
    {
      id: "c2",
      name: "Tomas Vale",
      gender: "Male",
      age: "40s",
      personality: "Calm, practical, hiding unease",
      visualPrompt:
        "Dock engineer with worn canvas jacket, signal gloves, salt-stained boots, standing beside a silent warning mast on a foggy pier, cool coastal lighting",
      variations: [],
    }
  ],
  props: [],
  scenes: [
    {
      id: "s1",
      location: "North Breakwater Signal Pier",
      time: "Pre-dawn",
      atmosphere: "Windy, fog-heavy, electrically tense",
      visualPrompt:
        "Remote harbor breakwater with rusted signal mast, low fog over dark water, sodium lamps fading into blue dawn, wet concrete reflecting sparse warning lights, cinematic realism",
    }
  ],
  storyParagraphs: [
    {
      id: 1,
      text: "Lin Yue reaches the silent signal pier just before sunrise and realizes the emergency siren has been blinking in a repeating pattern all night.",
      sceneRefId: "s1",
    }
  ],
};

export const MOCK_SHOTS: Shot[] = [
  {
    id: "shot1",
    sceneId: "s1",
    actionSummary: "Lin Yue studies the dead lighthouse lamp and follows the last rotating beam line with her eyes.",
    cameraMovement: "Slow Tilt Up",
    characters: ["c1"],
    keyframes: [
      {
        id: "kf1a",
        type: "start",
        visualPrompt:
          "Medium shot of Lin Yue on a wet breakwater, chin lowered over a coded siren note, fog drifting behind her, cold blue dawn light, restrained cinematic composition",
        status: 'completed',
        imageUrl: "https://picsum.photos/seed/glass-harbor-1/800/450",
      },
      {
        id: "kf1b",
        type: "end",
        visualPrompt:
          "Medium shot tilting upward as Lin Yue looks toward the black lighthouse lens, a thin stripe of dawn opening through the fog, tension rising in the frame",
        status: 'pending',
      }
    ],
    interval: { id: "int1", startKeyframeId: "kf1a", endKeyframeId: "kf1b", duration: 3, motionStrength: 4, status: 'pending' }
  },
  {
    id: "shot2",
    sceneId: "s1",
    actionSummary: "Tomas Vale emerges through the fog and silently hands Lin Yue the maintenance key that should not exist anymore.",
    cameraMovement: "Track In",
    characters: ["c1", "c2"],
    keyframes: [
      {
        id: "kf2a",
        type: "start",
        visualPrompt:
          "Wide shot of the signal pier in dense sea fog, Tomas appearing as a distant silhouette beside the warning mast while Lin Yue turns toward him",
        status: 'pending',
      },
      {
        id: "kf2b",
        type: "end",
        visualPrompt:
          "Closer two-shot on the wet pier, Tomas extending a corroded brass key toward Lin Yue, fog backlight and harbor lamps shaping a restrained mystery-drama mood",
        status: 'pending',
      }
    ],
    interval: { id: "int2", startKeyframeId: "kf2a", endKeyframeId: "kf2b", duration: 4, motionStrength: 3, status: 'pending' }
  }
];
