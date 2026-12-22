import { DEFAULT_CHAT_MODEL_ID } from '../../types/model';
import type {
  WorldCharacterAnchor,
  WorldFaction,
  WorldHistoricalEvent,
  WorldLocation,
  WorldRegion,
  WorldRule,
  Worldview,
} from '../../core/types';
import i18n from '../../locales';
import {
  chatCompletion,
  chatCompletionStream,
  getActiveChatModel,
  logScriptProgress,
  parseJsonWithRecovery,
  retryOperation,
} from './apiCore';
import {
  buildSuggestedWorldMapPrompt,
  buildWorldviewPromptBlock,
  createWorldCharacterAnchorDraft,
  createWorldFactionDraft,
  createWorldHistoricalEventDraft,
  createWorldLocationDraft,
  createWorldRegionDraft,
  createWorldRuleDraft,
  hasWorldviewContent,
  normalizeWorldview,
} from '../worldviewService';

const tw = (key: string, options?: Record<string, unknown>) =>
  i18n.t(`worldview:${key}`, { defaultValue: key, ...options });

const WORLDVIEW_SERVICE_ERROR_KEYS = {
  worldviewDraft: {
    invalidJson: 'serviceErrors.worldviewDraft.invalidJson',
    unusable: 'serviceErrors.worldviewDraft.unusable',
  },
  worldviewSeed: {
    invalidJson: 'serviceErrors.worldviewSeed.invalidJson',
    unusable: 'serviceErrors.worldviewSeed.unusable',
  },
  factionBatch: {
    invalidJson: 'serviceErrors.factionBatch.invalidJson',
    unusable: 'serviceErrors.factionBatch.unusable',
  },
  ruleBatch: {
    invalidJson: 'serviceErrors.ruleBatch.invalidJson',
    unusable: 'serviceErrors.ruleBatch.unusable',
  },
  locationSeed: {
    invalidJson: 'serviceErrors.locationSeed.invalidJson',
    unusable: 'serviceErrors.locationSeed.unusable',
  },
  historicalEventBatch: {
    invalidJson: 'serviceErrors.historicalEventBatch.invalidJson',
    unusable: 'serviceErrors.historicalEventBatch.unusable',
  },
  characterAnchorBatch: {
    invalidJson: 'serviceErrors.characterAnchorBatch.invalidJson',
    unusable: 'serviceErrors.characterAnchorBatch.unusable',
  },
  worldMapDraft: {
    invalidJson: 'serviceErrors.worldMapDraft.invalidJson',
    unusable: 'serviceErrors.worldMapDraft.unusable',
  },
  regionDraft: {
    invalidJson: 'serviceErrors.regionDraft.invalidJson',
    unusable: 'serviceErrors.regionDraft.unusable',
  },
  locationDraft: {
    invalidJson: 'serviceErrors.locationDraft.invalidJson',
    unusable: 'serviceErrors.locationDraft.unusable',
  },
} as const;

interface GenerateWorldviewFromStoryOptions {
  projectTitle?: string;
  projectDescription?: string;
  storyText: string;
  currentWorldview?: Worldview;
  language?: string;
  model?: string;
  abortSignal?: AbortSignal;
}

interface GenerateWorldMapDraftOptions extends GenerateWorldviewFromStoryOptions {}

interface GenerateWorldviewSeedOptions extends GenerateWorldviewFromStoryOptions {}

interface GenerateWorldFactionBatchOptions extends GenerateWorldviewFromStoryOptions {}

interface GenerateWorldRuleBatchOptions extends GenerateWorldviewFromStoryOptions {}

interface GenerateWorldLocationSeedOptions extends GenerateWorldviewFromStoryOptions {}

interface GenerateWorldHistoricalEventBatchOptions extends GenerateWorldviewFromStoryOptions {}

interface GenerateWorldCharacterAnchorBatchOptions extends GenerateWorldviewFromStoryOptions {}

interface GenerateWorldRegionFromStoryOptions extends GenerateWorldviewFromStoryOptions {
  targetRegion?: Partial<WorldRegion>;
}

interface GenerateWorldLocationFromStoryOptions extends GenerateWorldviewFromStoryOptions {
  targetLocation?: Partial<WorldLocation>;
  preferredRegionId?: string;
}

type GeneratedWorldFactionPayload = Partial<WorldFaction> & {
  faction?: Partial<WorldFaction>;
};

type GeneratedWorldRulePayload = Partial<WorldRule> & {
  rule?: Partial<WorldRule>;
};

type GeneratedWorldHistoricalEventPayload = Partial<WorldHistoricalEvent> & {
  event?: Partial<WorldHistoricalEvent>;
  involvedFactions?: string[];
  involvedFactionNames?: string[];
  relatedRegions?: string[];
  relatedRegionNames?: string[];
};

type GeneratedWorldCharacterAnchorPayload = Partial<WorldCharacterAnchor> & {
  anchor?: Partial<WorldCharacterAnchor>;
  factionName?: string;
  homeRegionName?: string;
  homeLocationName?: string;
};

type GeneratedWorldviewPayload = Partial<Worldview> & {
  worldview?: Partial<Worldview>;
  factions?: GeneratedWorldFactionPayload[];
  rules?: GeneratedWorldRulePayload[];
  historicalEvents?: GeneratedWorldHistoricalEventPayload[];
  characterAnchors?: GeneratedWorldCharacterAnchorPayload[];
  regions?: Array<Partial<WorldRegion> & { regionName?: string }>;
  locations?: Array<
    Partial<WorldLocation> & {
      regionName?: string;
      region?: string;
    }
  >;
};

type GeneratedWorldMapPayload = Partial<Worldview['map']> & {
  map?: Partial<Worldview['map']>;
};

type GeneratedWorldRegionPayload = Partial<WorldRegion> & {
  region?: Partial<WorldRegion>;
};

type GeneratedWorldLocationPayload = (Partial<WorldLocation> & {
  regionName?: string;
  region?: string;
}) & {
  location?: Partial<WorldLocation> & {
    regionName?: string;
    region?: string;
  };
};

const compactText = (value?: string | null): string => String(value || '').replace(/\s+/g, ' ').trim();

const truncateText = (value: string, maxChars: number): string => {
  const normalized = compactText(value);
  if (!normalized) return '';
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, Math.max(0, maxChars - 3)).trim()}...`;
};

const slugifyId = (value: string, fallback: string): string => {
  const normalized = compactText(value)
    .toLowerCase()
    .replace(/[\s/]+/g, '-')
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');

  return normalized || fallback;
};

const normalizeKey = (value?: string | null): string =>
  compactText(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const ensureUniqueId = (usedIds: Set<string>, value: string, fallback: string): string => {
  const seed = slugifyId(value, fallback);
  let candidate = seed;
  let index = 2;
  while (usedIds.has(candidate)) {
    candidate = `${seed}-${index}`;
    index += 1;
  }
  usedIds.add(candidate);
  return candidate;
};

const mergeText = (nextValue?: string | null, currentValue?: string | null, preferCurrent: boolean = false): string => {
  const nextText = compactText(nextValue);
  const currentText = compactText(currentValue);
  return preferCurrent ? currentText || nextText : nextText || currentText;
};

const normalizeStringArray = (values?: string[] | null): string[] =>
  Array.isArray(values)
    ? Array.from(new Set(values.map((value) => compactText(value)).filter(Boolean)))
    : [];

const normalizeFactionDraft = (faction?: Partial<WorldFaction>): WorldFaction => {
  const base = createWorldFactionDraft();
  return {
    ...base,
    id: compactText(faction?.id) || base.id,
    name: compactText(faction?.name),
    summary: compactText(faction?.summary),
    goals: compactText(faction?.goals),
    ideology: compactText(faction?.ideology),
    powerBase: compactText(faction?.powerBase),
    relationships: compactText(faction?.relationships),
    visualStyle: compactText(faction?.visualStyle),
    musicStyle: compactText(faction?.musicStyle),
  };
};

const normalizeRuleDraft = (rule?: Partial<WorldRule>): WorldRule => {
  const base = createWorldRuleDraft();
  return {
    ...base,
    id: compactText(rule?.id) || base.id,
    name: compactText(rule?.name),
    summary: compactText(rule?.summary),
    scope: compactText(rule?.scope),
    impact: compactText(rule?.impact),
    exceptions: compactText(rule?.exceptions),
  };
};

const normalizeHistoricalEventDraft = (event?: Partial<WorldHistoricalEvent>): WorldHistoricalEvent => {
  const base = createWorldHistoricalEventDraft();
  return {
    ...base,
    id: compactText(event?.id) || base.id,
    name: compactText(event?.name),
    era: compactText(event?.era),
    summary: compactText(event?.summary),
    consequences: compactText(event?.consequences),
    involvedFactionIds: normalizeStringArray(event?.involvedFactionIds),
    relatedRegionIds: normalizeStringArray(event?.relatedRegionIds),
  };
};

const normalizeCharacterAnchorDraft = (anchor?: Partial<WorldCharacterAnchor>): WorldCharacterAnchor => {
  const base = createWorldCharacterAnchorDraft();
  return {
    ...base,
    id: compactText(anchor?.id) || base.id,
    characterName: compactText(anchor?.characterName),
    factionId: compactText(anchor?.factionId) || undefined,
    homeRegionId: compactText(anchor?.homeRegionId) || undefined,
    homeLocationId: compactText(anchor?.homeLocationId) || undefined,
    worldviewRole: compactText(anchor?.worldviewRole),
    worldviewNeed: compactText(anchor?.worldviewNeed),
    taboo: compactText(anchor?.taboo),
    signatureMotif: compactText(anchor?.signatureMotif),
  };
};

const normalizeRegionDraft = (region?: Partial<WorldRegion>): WorldRegion => {
  const base = createWorldRegionDraft();
  return {
    ...base,
    id: compactText(region?.id) || base.id,
    name: compactText(region?.name),
    summary: compactText(region?.summary),
    climate: compactText(region?.climate),
    terrain: compactText(region?.terrain),
    culture: compactText(region?.culture),
    architecture: compactText(region?.architecture),
    visualStyle: compactText(region?.visualStyle),
    colorPalette: compactText(region?.colorPalette),
    musicStyle: compactText(region?.musicStyle),
    ambientSound: compactText(region?.ambientSound),
    landmarks: compactText(region?.landmarks),
  };
};

const normalizeLocationDraft = (location?: Partial<WorldLocation>, regionId?: string): WorldLocation => {
  const base = createWorldLocationDraft(regionId);
  return {
    ...base,
    id: compactText(location?.id) || base.id,
    name: compactText(location?.name),
    regionId: compactText(location?.regionId) || base.regionId,
    type: compactText(location?.type),
    summary: compactText(location?.summary),
    visualAnchor: compactText(location?.visualAnchor),
    storyFunction: compactText(location?.storyFunction),
    bestTime: compactText(location?.bestTime),
    mood: compactText(location?.mood),
    musicCue: compactText(location?.musicCue),
  };
};

const buildTargetRegionSeed = (region?: Partial<WorldRegion>): string => {
  if (!region) return '';
  const normalized = normalizeRegionDraft(region);

  return [
    normalized.name ? `Name: ${normalized.name}` : '',
    normalized.summary ? `Summary: ${normalized.summary}` : '',
    normalized.climate ? `Climate: ${normalized.climate}` : '',
    normalized.terrain ? `Terrain: ${normalized.terrain}` : '',
    normalized.culture ? `Culture: ${normalized.culture}` : '',
    normalized.architecture ? `Architecture: ${normalized.architecture}` : '',
    normalized.visualStyle ? `Visual style: ${normalized.visualStyle}` : '',
    normalized.colorPalette ? `Color palette: ${normalized.colorPalette}` : '',
    normalized.musicStyle ? `Music style: ${normalized.musicStyle}` : '',
    normalized.ambientSound ? `Ambient sound: ${normalized.ambientSound}` : '',
    normalized.landmarks ? `Landmarks: ${normalized.landmarks}` : '',
  ]
    .filter(Boolean)
    .join('\n');
};

const buildTargetLocationSeed = (location?: Partial<WorldLocation>, preferredRegion?: WorldRegion): string => {
  if (!location && !preferredRegion) return '';
  const normalized = normalizeLocationDraft(location, preferredRegion?.id);

  return [
    normalized.name ? `Name: ${normalized.name}` : '',
    preferredRegion?.name ? `Preferred region: ${preferredRegion.name}` : '',
    preferredRegion?.id ? `Preferred regionId: ${preferredRegion.id}` : '',
    normalized.type ? `Type: ${normalized.type}` : '',
    normalized.summary ? `Summary: ${normalized.summary}` : '',
    normalized.visualAnchor ? `Visual anchor: ${normalized.visualAnchor}` : '',
    normalized.storyFunction ? `Story function: ${normalized.storyFunction}` : '',
    normalized.bestTime ? `Best time: ${normalized.bestTime}` : '',
    normalized.mood ? `Mood: ${normalized.mood}` : '',
    normalized.musicCue ? `Music cue: ${normalized.musicCue}` : '',
  ]
    .filter(Boolean)
    .join('\n');
};

const buildRegionReferenceList = (worldview?: Worldview): string => {
  const normalized = normalizeWorldview(worldview);
  return normalized.regions
    .map((region) =>
      [
        `- ${region.id || '(missing-id)'}: ${region.name || '(unnamed region)'}`,
        region.summary ? `summary=${truncateText(region.summary, 120)}` : '',
      ]
        .filter(Boolean)
        .join(' | ')
    )
    .join('\n');
};

const buildFactionReferenceList = (worldview?: Worldview): string => {
  const normalized = normalizeWorldview(worldview);
  return normalized.factions
    .map((faction) =>
      [
        `- ${faction.id || '(missing-id)'}: ${faction.name || '(unnamed faction)'}`,
        faction.summary ? `summary=${truncateText(faction.summary, 120)}` : '',
        faction.powerBase ? `powerBase=${truncateText(faction.powerBase, 80)}` : '',
      ]
        .filter(Boolean)
        .join(' | ')
    )
    .join('\n');
};

const buildLocationReferenceList = (worldview?: Worldview): string => {
  const normalized = normalizeWorldview(worldview);
  return normalized.locations
    .map((location) =>
      [
        `- ${location.id || '(missing-id)'}: ${location.name || '(unnamed location)'}`,
        location.regionId ? `regionId=${location.regionId}` : '',
        location.summary ? `summary=${truncateText(location.summary, 100)}` : '',
      ]
        .filter(Boolean)
        .join(' | ')
    )
    .join('\n');
};

const buildFactionSeedList = (worldview?: Worldview): string => {
  const normalized = normalizeWorldview(worldview);
  return normalized.factions
    .map((faction) =>
      [
        `- id=${faction.id || '(missing-id)'}`,
        `name=${faction.name || '(unnamed faction)'}`,
        faction.summary ? `summary=${truncateText(faction.summary, 120)}` : '',
        faction.powerBase ? `powerBase=${truncateText(faction.powerBase, 100)}` : '',
      ]
        .filter(Boolean)
        .join(' | ')
    )
    .join('\n');
};

const buildRuleSeedList = (worldview?: Worldview): string => {
  const normalized = normalizeWorldview(worldview);
  return normalized.rules
    .map((rule) =>
      [
        `- id=${rule.id || '(missing-id)'}`,
        `name=${rule.name || '(unnamed rule)'}`,
        rule.summary ? `summary=${truncateText(rule.summary, 120)}` : '',
        rule.scope ? `scope=${truncateText(rule.scope, 100)}` : '',
      ]
        .filter(Boolean)
        .join(' | ')
    )
    .join('\n');
};

const buildRegionSeedPromptShape = () => `[
  {
    "id": "",
    "name": "",
    "summary": ""
  }
]`;

const buildFactionSeedPromptShape = () => `[
  {
    "id": "",
    "name": "",
    "summary": "",
    "powerBase": ""
  }
]`;

const buildRuleSeedPromptShape = () => `[
  {
    "id": "",
    "name": "",
    "summary": "",
    "scope": ""
  }
]`;

const buildLocationSeedPromptShape = () => `[
  {
    "id": "",
    "name": "",
    "regionId": "",
    "type": "",
    "summary": ""
  }
]`;

const buildFactionDetailPromptShape = () => `[
  {
    "id": "",
    "name": "",
    "summary": "",
    "goals": "",
    "ideology": "",
    "powerBase": "",
    "relationships": "",
    "visualStyle": "",
    "musicStyle": ""
  }
]`;

const buildRuleDetailPromptShape = () => `[
  {
    "id": "",
    "name": "",
    "summary": "",
    "scope": "",
    "impact": "",
    "exceptions": ""
  }
]`;

const buildHistoricalEventPromptShape = () => `[
  {
    "id": "",
    "name": "",
    "era": "",
    "summary": "",
    "consequences": "",
    "involvedFactionIds": [""],
    "relatedRegionIds": [""]
  }
]`;

const buildCharacterAnchorPromptShape = () => `[
  {
    "id": "",
    "characterName": "",
    "factionId": "",
    "homeRegionId": "",
    "homeLocationId": "",
    "worldviewRole": "",
    "worldviewNeed": "",
    "taboo": "",
    "signatureMotif": ""
  }
]`;

const buildWorldviewPromptShape = () => `{
  "name": "",
  "concept": "",
  "era": "",
  "climate": "",
  "techLevel": "",
  "culturalTone": "",
  "coreConflict": "",
  "consistencyRules": "",
  "visualIdentity": "",
  "soundtrackDirection": "",
  "map": {
    "prompt": "",
    "notes": ""
  },
  "factions": [
    {
      "id": "",
      "name": "",
      "summary": "",
      "goals": "",
      "ideology": "",
      "powerBase": "",
        "relationships": "",
        "visualStyle": "",
        "musicStyle": ""
      }
    ],
  "rules": [
    {
      "id": "",
      "name": "",
        "summary": "",
        "scope": "",
        "impact": "",
        "exceptions": ""
      }
    ],
  "historicalEvents": [
    {
      "id": "",
      "name": "",
      "era": "",
        "summary": "",
        "consequences": "",
        "involvedFactionIds": [""],
        "relatedRegionIds": [""]
      }
    ],
  "characterAnchors": [
    {
      "id": "",
      "characterName": "",
      "factionId": "",
      "homeRegionId": "",
      "homeLocationId": "",
        "worldviewRole": "",
        "worldviewNeed": "",
        "taboo": "",
        "signatureMotif": ""
      }
    ],
  "regions": [
    {
      "id": "",
      "name": "",
      "summary": "",
      "climate": "",
      "terrain": "",
      "culture": "",
      "architecture": "",
        "visualStyle": "",
        "colorPalette": "",
        "musicStyle": "",
        "ambientSound": "",
        "landmarks": ""
      }
    ],
  "locations": [
    {
      "id": "",
      "name": "",
      "regionId": "",
      "type": "",
        "summary": "",
        "visualAnchor": "",
        "storyFunction": "",
        "bestTime": "",
        "mood": "",
        "musicCue": ""
      }
    ]
  }`;

const buildWorldbuildingPrompt = ({
  projectTitle,
  projectDescription,
  storyText,
  currentWorldview,
  language,
}: GenerateWorldviewFromStoryOptions): string => {
  const worldviewGuide = buildWorldviewPromptBlock(currentWorldview, {
    mode: 'structure',
    maxChars: 1800,
  });

  return `
You are a senior worldbuilding designer for serialized animated drama development.
Read the story source and extract a reusable, production-friendly worldview bible.

Goals:
- Infer a stable world concept that helps later character, scene, and shot generation stay consistent.
- Build a map direction, 3-6 major regions, 5-10 concrete locations, key factions, explicit world rules, important historical events, and character-world anchors when the story supports them.
- Link every location to a regionId whenever possible.
- Link historicalEvents to existing factionIds and regionIds whenever possible.
- Link characterAnchors to existing faction/location/region ids whenever possible.
 - Preserve compatible existing worldview details when they already fit the story.

Output rules:
- Reply with JSON only.
- Use ${language || 'Chinese'} for all descriptive text values.
- Use empty strings for unknown text fields, never null.
- Use slug-like ids for ids when possible.
- Keep the JSON shape exactly as follows:
${buildWorldviewPromptShape()}

Map prompt requirements:
- Write it as an image-generation prompt for a production concept map or atlas board.
- Focus on geography readability, region distinction, key landmarks, routes, symbols, and labeling style.
- Do not describe it as a cinematic scene still.

Project title:
${projectTitle ? truncateText(projectTitle, 200) : '(untitled project)'}

Project description:
${projectDescription ? truncateText(projectDescription, 1200) : '(no project description provided)'}

${worldviewGuide ? `Existing worldview guide to preserve when compatible:
${worldviewGuide}
` : ''}

Story source:
${truncateText(storyText, 18000)}
`;
};

const buildWorldMapPrompt = ({
  projectTitle,
  projectDescription,
  storyText,
  currentWorldview,
  language,
}: GenerateWorldMapDraftOptions): string => {
  const worldviewGuide = buildWorldviewPromptBlock(currentWorldview, {
    mode: 'structure',
    maxChars: 1600,
  });
  const currentMap = normalizeWorldview(currentWorldview).map;

  return `
You are a senior map designer for serialized animated drama development.
Read the story source and worldview guide, then create a production-friendly map prompt and legend notes.

Goals:
- Produce a reusable image-generation prompt for a world map, atlas board, or geography overview image.
- Make regions, landmark hierarchy, routes, symbols, and labeling conventions readable for later visual generation.
- Use the map notes field to explain legend ideas, focus areas, scale hints, and what should be emphasized or avoided.
- Preserve compatible manual decisions from the existing worldview instead of replacing them casually.

Output rules:
- Reply with JSON only.
- Use ${language || 'Chinese'} for all descriptive text values.
- Use empty strings for unknown fields, never null.
- Keep the JSON shape exactly as follows:
{
  "prompt": "",
  "notes": ""
}

Map prompt rules:
- Write it as an image-generation prompt for a concept map, story atlas page, or world geography board.
- Do not describe it as a cinematic frame, a scene still, or a character illustration.
- Mention geography readability, region distinction, key landmarks, route markings, and label style.

Project title:
${projectTitle ? truncateText(projectTitle, 200) : '(untitled project)'}

Project description:
${projectDescription ? truncateText(projectDescription, 1200) : '(no project description provided)'}

${worldviewGuide ? `Current worldview guide:
${worldviewGuide}
` : ''}

${currentMap.prompt || currentMap.notes ? `Current map draft to preserve when useful:
Prompt: ${truncateText(currentMap.prompt, 600) || '(empty)'}
Notes: ${truncateText(currentMap.notes, 600) || '(empty)'}
` : ''}

Story source:
${truncateText(storyText, 16000)}
`;
};

const buildRegionPrompt = ({
  projectTitle,
  projectDescription,
  storyText,
  currentWorldview,
  targetRegion,
  language,
}: GenerateWorldRegionFromStoryOptions): string => {
  const worldviewGuide = buildWorldviewPromptBlock(currentWorldview, {
    mode: 'structure',
    maxChars: 1500,
  });
  const regionSeed = buildTargetRegionSeed(targetRegion);

  return `
You are a senior worldbuilding designer for serialized animated drama development.
Read the story source and current worldview guide, then draft one reusable world region.

Goals:
- Create or refine one region that can be reused across future episodes.
- Make the region visually, culturally, geographically, and musically distinct.
 - Preserve compatible manual naming and existing region details when provided.
- Fit the region into the current worldview instead of inventing disconnected lore.

Output rules:
- Reply with JSON only.
- Use ${language || 'Chinese'} for all descriptive text values.
- Use empty strings for unknown fields, never null.
- Keep the JSON shape exactly as follows:
{
  "name": "",
  "summary": "",
  "climate": "",
  "terrain": "",
  "culture": "",
  "architecture": "",
  "visualStyle": "",
  "colorPalette": "",
  "musicStyle": "",
  "ambientSound": "",
  "landmarks": ""
}

Region drafting rules:
- If the target region already has a strong name, keep that exact name unless it obviously conflicts with the story.
- Avoid duplicating existing regions unless the target draft is clearly the same place being refined.
- Make the musicStyle and ambientSound fields specific enough to guide later scene generation.

Project title:
${projectTitle ? truncateText(projectTitle, 200) : '(untitled project)'}

Project description:
${projectDescription ? truncateText(projectDescription, 1200) : '(no project description provided)'}

${worldviewGuide ? `Current worldview guide:
${worldviewGuide}
` : ''}

${regionSeed ? `Target region draft to refine:
${regionSeed}
` : ''}

Story source:
${truncateText(storyText, 16000)}
`;
};

const buildLocationPrompt = ({
  projectTitle,
  projectDescription,
  storyText,
  currentWorldview,
  targetLocation,
  preferredRegionId,
  language,
}: GenerateWorldLocationFromStoryOptions): string => {
  const worldviewGuide = buildWorldviewPromptBlock(currentWorldview, {
    mode: 'structure',
    maxChars: 1500,
  });
  const normalizedWorldview = normalizeWorldview(currentWorldview);
  const preferredRegion = preferredRegionId
    ? normalizedWorldview.regions.find((region) => region.id === preferredRegionId)
    : undefined;
  const locationSeed = buildTargetLocationSeed(targetLocation, preferredRegion);

  return `
You are a senior worldbuilding designer for serialized animated drama development.
Read the story source and worldview guide, then draft one reusable location.

Goals:
- Create or refine one concrete location that can anchor later scene, storyboard, and music prompting.
- Give the location a clear story function, visual anchor, mood, and music cue.
- Place it into an existing region whenever possible.
 - Preserve compatible manual naming and region placement from the target draft when provided.

Output rules:
- Reply with JSON only.
- Use ${language || 'Chinese'} for all descriptive text values.
- Use empty strings for unknown fields, never null.
- Keep the JSON shape exactly as follows:
{
  "name": "",
  "regionId": "",
  "type": "",
  "summary": "",
  "visualAnchor": "",
  "storyFunction": "",
  "bestTime": "",
  "mood": "",
  "musicCue": ""
}

Location drafting rules:
- If the target location already has a strong name, keep that exact name unless it clearly conflicts with the story.
- If a preferred region is provided, use that exact regionId unless the target draft is clearly better aligned elsewhere.
- Reuse exact existing region ids from the worldview guide whenever possible.
- Make the musicCue field useful for later soundtrack or ambience prompting.

Project title:
${projectTitle ? truncateText(projectTitle, 200) : '(untitled project)'}

Project description:
${projectDescription ? truncateText(projectDescription, 1200) : '(no project description provided)'}

${worldviewGuide ? `Current worldview guide:
${worldviewGuide}
` : ''}

${locationSeed ? `Target location draft to refine:
${locationSeed}
` : ''}

  Story source:
  ${truncateText(storyText, 16000)}
`;
};

const buildWorldviewSeedPrompt = ({
  projectTitle,
  projectDescription,
  storyText,
  currentWorldview,
  language,
}: GenerateWorldviewSeedOptions): string => {
  const worldviewGuide = buildWorldviewPromptBlock(currentWorldview, {
    mode: 'structure',
    maxChars: 1500,
  });
  const existingRegions = buildRegionReferenceList(currentWorldview);
  const existingFactions = buildFactionReferenceList(currentWorldview);
  const existingRules = buildRuleSeedList(currentWorldview);

  return `
You are a principal worldbuilding architect for serialized animated drama development.
Read the story source and create the stable seed layer for later parallel generation.

Goals:
- Infer the core worldview fields that should remain stable across later story, scene, and shot generation.
- Draft only the high-confidence structural seeds for regions, factions, and world rules.
- Prefer reusable, production-friendly names and summaries over exhaustive lore.
 - Preserve compatible existing ids and names when they clearly match the same entity.

Output rules:
- Reply with JSON only.
- Use ${language || 'Chinese'} for all descriptive text values.
- Use empty strings for unknown fields, never null.
- Keep arrays short and high-signal: usually 3-6 regions, 2-5 factions, and 3-6 rules when the story supports them.
- Keep the JSON shape exactly as follows:
{
  "name": "",
  "concept": "",
  "era": "",
  "climate": "",
  "techLevel": "",
  "culturalTone": "",
  "coreConflict": "",
  "consistencyRules": "",
  "visualIdentity": "",
  "soundtrackDirection": "",
  "regions": ${buildRegionSeedPromptShape()},
  "factions": ${buildFactionSeedPromptShape()},
  "rules": ${buildRuleSeedPromptShape()}
}

Seed drafting rules:
- Region, faction, and rule ids must be slug-like and stable.
 - If an existing item is clearly the same entity, keep its exact id and name.
- Do not generate locations, historical events, or character anchors in this step.
 - Focus on the strongest structural layer only.

Project title:
${projectTitle ? truncateText(projectTitle, 200) : '(untitled project)'}

Project description:
${projectDescription ? truncateText(projectDescription, 1200) : '(no project description provided)'}

${worldviewGuide ? `Current worldview guide:
${worldviewGuide}
` : ''}

${existingRegions ? `Existing regions to preserve when compatible:
${existingRegions}
` : ''}

${existingFactions ? `Existing factions to preserve when compatible:
${existingFactions}
` : ''}

${existingRules ? `Existing rules to preserve when compatible:
${existingRules}
` : ''}

Story source:
${truncateText(storyText, 16000)}
`;
};

const buildFactionBatchPrompt = ({
  projectTitle,
  projectDescription,
  storyText,
  currentWorldview,
  language,
}: GenerateWorldFactionBatchOptions): string => {
  const worldviewGuide = buildWorldviewPromptBlock(currentWorldview, {
    mode: 'structure',
    maxChars: 1600,
  });
  const factionSeedList = buildFactionSeedList(currentWorldview);
  const regionRefs = buildRegionReferenceList(currentWorldview);

  return `
You are a senior worldbuilding designer refining factions for serialized animated drama.
Read the story source and flesh out every listed faction into a reusable production-ready faction sheet.

Goals:
- Expand each provided faction seed into a richer faction entry for later script and scene generation.
- Keep exact ids from the provided faction seed list.
- Make power structure, goals, relationships, and audiovisual identity specific enough to drive future prompts.
 - Preserve compatible existing faction details when provided.

Output rules:
- Reply with JSON only.
- Use ${language || 'Chinese'} for all descriptive text values.
- Use empty strings for unknown fields, never null.
- Return the same faction set as the provided seed list unless a listed faction is clearly invalid.
- Keep the JSON shape exactly as follows:
{
  "factions": ${buildFactionDetailPromptShape()}
}

Faction drafting rules:
- Preserve each provided faction id exactly.
- Preserve each provided faction name unless the story clearly contradicts it.
- Do not invent unrelated extra factions just to fill space.
- Relationships should refer to the other listed factions naturally, but remain readable text, not ids.

Project title:
${projectTitle ? truncateText(projectTitle, 200) : '(untitled project)'}

Project description:
${projectDescription ? truncateText(projectDescription, 1200) : '(no project description provided)'}

${worldviewGuide ? `Current worldview guide:
${worldviewGuide}
` : ''}

${regionRefs ? `Current region references:
${regionRefs}
` : ''}

Target faction seeds:
${factionSeedList || '(none)'}

Story source:
${truncateText(storyText, 16000)}
`;
};

const buildRuleBatchPrompt = ({
  projectTitle,
  projectDescription,
  storyText,
  currentWorldview,
  language,
}: GenerateWorldRuleBatchOptions): string => {
  const worldviewGuide = buildWorldviewPromptBlock(currentWorldview, {
    mode: 'structure',
    maxChars: 1600,
  });
  const ruleSeedList = buildRuleSeedList(currentWorldview);

  return `
You are a senior worldbuilding designer refining world rules for serialized animated drama.
Read the story source and flesh out every listed rule into a reusable world rule sheet.

Goals:
- Expand each provided rule seed into a specific world rule that constrains later writing and visual generation.
- Keep exact ids from the provided rule seed list.
- Clarify scope, impact, and exceptions so later plot writing stays consistent.
 - Preserve compatible existing rule details when provided.

Output rules:
- Reply with JSON only.
- Use ${language || 'Chinese'} for all descriptive text values.
- Use empty strings for unknown fields, never null.
- Return the same rule set as the provided seed list unless a listed rule is clearly invalid.
- Keep the JSON shape exactly as follows:
{
  "rules": ${buildRuleDetailPromptShape()}
}

Rule drafting rules:
- Preserve each provided rule id exactly.
- Preserve each provided rule name unless the story clearly contradicts it.
- Do not generate unrelated filler rules.
- Keep the wording production-friendly and easy to reuse in future prompts.

Project title:
${projectTitle ? truncateText(projectTitle, 200) : '(untitled project)'}

Project description:
${projectDescription ? truncateText(projectDescription, 1200) : '(no project description provided)'}

${worldviewGuide ? `Current worldview guide:
${worldviewGuide}
` : ''}

Target rule seeds:
${ruleSeedList || '(none)'}

Story source:
${truncateText(storyText, 16000)}
`;
};

const buildLocationSeedPrompt = ({
  projectTitle,
  projectDescription,
  storyText,
  currentWorldview,
  language,
}: GenerateWorldLocationSeedOptions): string => {
  const worldviewGuide = buildWorldviewPromptBlock(currentWorldview, {
    mode: 'structure',
    maxChars: 1700,
  });
  const regionRefs = buildRegionReferenceList(currentWorldview);
  const existingLocations = buildLocationReferenceList(currentWorldview);

  return `
You are a senior worldbuilding designer preparing location seeds for serialized animated drama.
Read the story source and draft concise reusable locations that fit the current regions.

Goals:
- Draft concrete location seeds that can later be expanded into richer location sheets.
- Anchor each location to an existing regionId whenever possible.
- Prefer 5-10 strong reusable locations over many weak or duplicate ones.
 - Preserve compatible existing location seeds when provided.

Output rules:
- Reply with JSON only.
- Use ${language || 'Chinese'} for all descriptive text values.
- Use empty strings for unknown fields, never null.
- Keep the JSON shape exactly as follows:
{
  "locations": ${buildLocationSeedPromptShape()}
}

Location seed rules:
- Use exact existing region ids from the region reference list.
- Keep summaries concise and structural in this step.
- Reuse exact ids for compatible existing locations when appropriate.
- Avoid duplicate locations that differ only by wording.

Project title:
${projectTitle ? truncateText(projectTitle, 200) : '(untitled project)'}

Project description:
${projectDescription ? truncateText(projectDescription, 1200) : '(no project description provided)'}

${worldviewGuide ? `Current worldview guide:
${worldviewGuide}
` : ''}

Current region references:
${regionRefs || '(none)'}

${existingLocations ? `Existing locations to preserve when compatible:
${existingLocations}
` : ''}

Story source:
${truncateText(storyText, 16000)}
`;
};

const buildHistoricalEventsPrompt = ({
  projectTitle,
  projectDescription,
  storyText,
  currentWorldview,
  language,
}: GenerateWorldHistoricalEventBatchOptions): string => {
  const worldviewGuide = buildWorldviewPromptBlock(currentWorldview, {
    mode: 'structure',
    maxChars: 1700,
  });
  const regionRefs = buildRegionReferenceList(currentWorldview);
  const factionRefs = buildFactionReferenceList(currentWorldview);

  return `
You are a senior worldbuilding designer extracting historical worldbuilding for serialized animated drama.
Read the story source and current worldview guide, then draft the major historical events that matter for future story logic.

Goals:
- Produce only the most consequential historical events that explain today's power balance, taboos, or scars.
- Link each event to exact existing factionIds and regionIds whenever possible.
 - Keep the output reusable for later script writing and scene development.

Output rules:
- Reply with JSON only.
- Use ${language || 'Chinese'} for all descriptive text values.
- Use empty strings for unknown fields, never null.
- Keep the JSON shape exactly as follows:
{
  "historicalEvents": ${buildHistoricalEventPromptShape()}
}

Historical event rules:
- Use exact ids from the faction and region references.
- Prefer 2-5 high-signal events over a long timeline.
- Do not invent disconnected lore that is not supported by the story.

Project title:
${projectTitle ? truncateText(projectTitle, 200) : '(untitled project)'}

Project description:
${projectDescription ? truncateText(projectDescription, 1200) : '(no project description provided)'}

${worldviewGuide ? `Current worldview guide:
${worldviewGuide}
` : ''}

Current faction references:
${factionRefs || '(none)'}

Current region references:
${regionRefs || '(none)'}

Story source:
${truncateText(storyText, 16000)}
`;
};

const buildCharacterAnchorsPrompt = ({
  projectTitle,
  projectDescription,
  storyText,
  currentWorldview,
  language,
}: GenerateWorldCharacterAnchorBatchOptions): string => {
  const worldviewGuide = buildWorldviewPromptBlock(currentWorldview, {
    mode: 'structure',
    maxChars: 1700,
  });
  const factionRefs = buildFactionReferenceList(currentWorldview);
  const regionRefs = buildRegionReferenceList(currentWorldview);
  const locationRefs = buildLocationReferenceList(currentWorldview);

  return `
You are a senior worldbuilding designer extracting character-world anchors for serialized animated drama.
Read the story source and current worldview guide, then draft the most useful recurring character anchors.

Goals:
- Create anchors only for characters whose worldview position matters for future story and scene generation.
- Link anchors to exact existing faction, region, and location ids whenever possible.
- Capture each character's role in the world, need, taboo, and signature motif in a reusable way.

Output rules:
- Reply with JSON only.
- Use ${language || 'Chinese'} for all descriptive text values.
- Use empty strings for unknown fields, never null.
- Keep the JSON shape exactly as follows:
{
  "characterAnchors": ${buildCharacterAnchorPromptShape()}
}

Character anchor rules:
- Use exact ids from the provided reference lists whenever possible.
- Prefer 2-6 strong recurring anchors over exhaustive cast coverage.
- Skip disposable one-scene characters.

Project title:
${projectTitle ? truncateText(projectTitle, 200) : '(untitled project)'}

Project description:
${projectDescription ? truncateText(projectDescription, 1200) : '(no project description provided)'}

${worldviewGuide ? `Current worldview guide:
${worldviewGuide}
` : ''}

Current faction references:
${factionRefs || '(none)'}

Current region references:
${regionRefs || '(none)'}

Current location references:
${locationRefs || '(none)'}

Story source:
${truncateText(storyText, 16000)}
`;
};

interface StructuredJsonGenerationOptions<TPayload, TResult> {
  prompt: string;
  model: string;
  temperature: number;
  maxTokens: number;
  useStream?: boolean;
  abortSignal?: AbortSignal;
  materialize: (payload: TPayload) => TResult;
  isUsable: (result: TResult) => boolean;
  repairLabel: string;
  invalidJsonError: string;
  unusableError: string;
}

const generateStructuredJsonResult = async <TPayload, TResult>({
  prompt,
  model,
  temperature,
  maxTokens,
  useStream = false,
  abortSignal,
  materialize,
  isUsable,
  repairLabel,
  invalidJsonError,
  unusableError,
}: StructuredJsonGenerationOptions<TPayload, TResult>): Promise<TResult> => {
  const requestJson = (nextPrompt: string, nextTemperature: number) =>
    retryOperation(
      () =>
        useStream
          ? chatCompletionStream(nextPrompt, model, nextTemperature, 'json_object', 600000, undefined, abortSignal, maxTokens)
          : chatCompletion(nextPrompt, model, nextTemperature, maxTokens, 'json_object', 600000, abortSignal),
      3,
      2000,
      abortSignal
    );

  const parsePayload = (rawText: string): TPayload | null => {
    try {
      return parseJsonWithRecovery<TPayload>(rawText);
    } catch {
      return null;
    }
  };

  const buildUsableResult = (rawText: string): { parsed: TPayload | null; result: TResult | null } => {
    const parsed = parsePayload(rawText);
    if (!parsed) {
      return { parsed: null, result: null };
    }

    const result = materialize(parsed);
    return isUsable(result)
      ? { parsed, result }
      : { parsed, result: null };
  };

  const responseText = await requestJson(prompt, temperature);
  const initialAttempt = buildUsableResult(responseText);
  if (initialAttempt.result) {
    return initialAttempt.result;
  }

  const repairReason = initialAttempt.parsed
    ? `did not contain a usable ${repairLabel}`
    : 'was not valid JSON';
  const repairPrompt = `${prompt}

Your previous output ${repairReason}.
Previous output:
${truncateText(responseText, 6000)}

Rewrite and output JSON again with these strict rules:
1) return exactly one valid JSON object
2) do not wrap the JSON in markdown code fences
3) do not output explanations, notes, or comments
4) keep the same requested JSON shape
5) make sure the JSON contains a usable ${repairLabel}`;

  const repairedText = await requestJson(repairPrompt, Math.max(0.2, temperature - 0.1));
  const repairedAttempt = buildUsableResult(repairedText);
  if (repairedAttempt.result) {
    return repairedAttempt.result;
  }

  throw new Error(repairedAttempt.parsed ? unusableError : invalidJsonError);
};

const resolveWorldbuildingModel = (requestedModel?: string): string =>
  compactText(requestedModel) || getActiveChatModel()?.id || DEFAULT_CHAT_MODEL_ID;

const resolveEntityMaps = (worldview?: Worldview) => {
  const normalized = normalizeWorldview(worldview);
  const regionIds = new Map<string, string>();
  const regionNames = new Map<string, string>();
  const factionIds = new Map<string, string>();
  const factionNames = new Map<string, string>();
  const locationIds = new Map<string, string>();
  const locationNames = new Map<string, string>();

  normalized.regions.forEach((region) => {
    const idKey = normalizeKey(region.id);
    const nameKey = normalizeKey(region.name);
    if (idKey) regionIds.set(idKey, region.id);
    if (nameKey && !regionNames.has(nameKey)) regionNames.set(nameKey, region.id);
  });

  normalized.factions.forEach((faction) => {
    const idKey = normalizeKey(faction.id);
    const nameKey = normalizeKey(faction.name);
    if (idKey) factionIds.set(idKey, faction.id);
    if (nameKey && !factionNames.has(nameKey)) factionNames.set(nameKey, faction.id);
  });

  normalized.locations.forEach((location) => {
    const idKey = normalizeKey(location.id);
    const nameKey = normalizeKey(location.name);
    if (idKey) locationIds.set(idKey, location.id);
    if (nameKey && !locationNames.has(nameKey)) locationNames.set(nameKey, location.id);
  });

  return {
    normalized,
    regionIds,
    regionNames,
    factionIds,
    factionNames,
    locationIds,
    locationNames,
  };
};

const resolveByMap = (
  rawValue: string | undefined,
  idMap: Map<string, string>,
  nameMap: Map<string, string>
): string | undefined => {
  const key = normalizeKey(rawValue);
  if (!key) return undefined;
  return idMap.get(key) || nameMap.get(key);
};

const materializeMapDraft = (
  payload: GeneratedWorldMapPayload,
  currentWorldview?: Worldview
): Worldview['map'] => {
  const raw = payload?.map && typeof payload.map === 'object' ? payload.map : payload;
  const current = normalizeWorldview(currentWorldview).map;
  const next = normalizeWorldview({ map: raw }).map;

  const merged = {
    image: current.image,
    prompt: mergeText(next.prompt, current.prompt),
    notes: mergeText(next.notes, current.notes),
  };

  if (!merged.prompt) {
    merged.prompt = buildSuggestedWorldMapPrompt(currentWorldview);
  }

  return merged;
};

const materializeRegionDraft = (
  payload: GeneratedWorldRegionPayload,
  targetRegion?: Partial<WorldRegion>
): WorldRegion => {
  const raw = payload?.region && typeof payload.region === 'object' ? payload.region : payload;
  const current = normalizeRegionDraft(targetRegion);
  const next = normalizeRegionDraft(raw);
  const preferCurrent = false;

  return {
    ...current,
    ...next,
    id: compactText(current.id) || next.id,
    name: mergeText(next.name, current.name, preferCurrent),
    summary: mergeText(next.summary, current.summary, preferCurrent),
    climate: mergeText(next.climate, current.climate, preferCurrent),
    terrain: mergeText(next.terrain, current.terrain, preferCurrent),
    culture: mergeText(next.culture, current.culture, preferCurrent),
    architecture: mergeText(next.architecture, current.architecture, preferCurrent),
    visualStyle: mergeText(next.visualStyle, current.visualStyle, preferCurrent),
    colorPalette: mergeText(next.colorPalette, current.colorPalette, preferCurrent),
    musicStyle: mergeText(next.musicStyle, current.musicStyle, preferCurrent),
    ambientSound: mergeText(next.ambientSound, current.ambientSound, preferCurrent),
    landmarks: mergeText(next.landmarks, current.landmarks, preferCurrent),
  };
};

const materializeLocationDraft = (
  payload: GeneratedWorldLocationPayload,
  currentWorldview?: Worldview,
  targetLocation?: Partial<WorldLocation>,
  preferredRegionId?: string
): WorldLocation => {
  const raw = payload?.location && typeof payload.location === 'object' ? payload.location : payload;
  const { regionIds, regionNames } = resolveEntityMaps(currentWorldview);
  const current = normalizeLocationDraft(targetLocation, preferredRegionId);
  const next = normalizeLocationDraft(raw, preferredRegionId);
  const preferCurrent = false;
  const resolvedRegionId =
    compactText(preferredRegionId) ||
    resolveByMap(raw.regionId || raw.regionName || raw.region, regionIds, regionNames) ||
    compactText(current.regionId) ||
    next.regionId ||
    undefined;

  return {
    ...current,
    ...next,
    id: compactText(current.id) || next.id,
    regionId: resolvedRegionId,
    name: mergeText(next.name, current.name, preferCurrent),
    type: mergeText(next.type, current.type, preferCurrent),
    summary: mergeText(next.summary, current.summary, preferCurrent),
    visualAnchor: mergeText(next.visualAnchor, current.visualAnchor, preferCurrent),
    storyFunction: mergeText(next.storyFunction, current.storyFunction, preferCurrent),
    bestTime: mergeText(next.bestTime, current.bestTime, preferCurrent),
    mood: mergeText(next.mood, current.mood, preferCurrent),
    musicCue: mergeText(next.musicCue, current.musicCue, preferCurrent),
  };
};

type MergeableNamedEntity = {
  id: string;
  name: string;
};

type MergeableEntity<T> = {
  id: string;
  key: string;
  value: T;
};

const findExistingIndex = <T extends MergeableNamedEntity>(items: T[], candidate: T): number => {
  const candidateIdKey = normalizeKey(candidate.id);
  const candidateNameKey = normalizeKey(candidate.name);
  return items.findIndex((item) => {
    const itemIdKey = normalizeKey(item.id);
    const itemNameKey = normalizeKey(item.name);
    return Boolean(
      (candidateIdKey && itemIdKey && candidateIdKey === itemIdKey) ||
        (candidateNameKey && itemNameKey && candidateNameKey === itemNameKey)
    );
  });
};

const mergeNamedEntities = <T extends MergeableNamedEntity>(
  currentItems: T[],
  nextItems: T[],
  mergeItem: (current: T, next: T) => T
): T[] => {
  const merged = [...currentItems];
  nextItems.forEach((nextItem) => {
    const existingIndex = findExistingIndex(merged, nextItem);
    if (existingIndex >= 0) {
      merged[existingIndex] = mergeItem(merged[existingIndex], nextItem);
      return;
    }
    merged.push(nextItem);
  });
  return merged;
};

const mergeEntities = <T>(
  currentItems: T[],
  nextItems: T[],
  getKey: (item: T) => string,
  mergeItem: (current: T, next: T) => T,
): T[] => {
  const merged = [...currentItems];
  nextItems.forEach((nextItem) => {
    const nextKey = normalizeKey(getKey(nextItem));
    const existingIndex = merged.findIndex((item) => {
      const itemKey = normalizeKey(getKey(item));
      return Boolean(nextKey && itemKey && nextKey === itemKey);
    });
    if (existingIndex >= 0) {
      merged[existingIndex] = mergeItem(merged[existingIndex], nextItem);
      return;
    }
    merged.push(nextItem);
  });
  return merged;
};

const mergeFactions = (current: WorldFaction[], next: WorldFaction[]): WorldFaction[] =>
  mergeNamedEntities(current, next, (existing, incoming) => {
    const preferCurrent = false;
    return {
      ...existing,
      ...incoming,
      id: existing.id || incoming.id,
      name: mergeText(incoming.name, existing.name, preferCurrent),
      summary: mergeText(incoming.summary, existing.summary, preferCurrent),
      goals: mergeText(incoming.goals, existing.goals, preferCurrent),
      ideology: mergeText(incoming.ideology, existing.ideology, preferCurrent),
      powerBase: mergeText(incoming.powerBase, existing.powerBase, preferCurrent),
      relationships: mergeText(incoming.relationships, existing.relationships, preferCurrent),
      visualStyle: mergeText(incoming.visualStyle, existing.visualStyle, preferCurrent),
      musicStyle: mergeText(incoming.musicStyle, existing.musicStyle, preferCurrent),
    };
  });

const mergeRules = (current: WorldRule[], next: WorldRule[]): WorldRule[] =>
  mergeNamedEntities(current, next, (existing, incoming) => {
    const preferCurrent = false;
    return {
      ...existing,
      ...incoming,
      id: existing.id || incoming.id,
      name: mergeText(incoming.name, existing.name, preferCurrent),
      summary: mergeText(incoming.summary, existing.summary, preferCurrent),
      scope: mergeText(incoming.scope, existing.scope, preferCurrent),
      impact: mergeText(incoming.impact, existing.impact, preferCurrent),
      exceptions: mergeText(incoming.exceptions, existing.exceptions, preferCurrent),
    };
  });

const mergeRegions = (current: WorldRegion[], next: WorldRegion[]): WorldRegion[] =>
  mergeNamedEntities(current, next, (existing, incoming) => {
    const preferCurrent = false;
    return {
      ...existing,
      ...incoming,
      id: existing.id || incoming.id,
      name: mergeText(incoming.name, existing.name, preferCurrent),
      summary: mergeText(incoming.summary, existing.summary, preferCurrent),
      climate: mergeText(incoming.climate, existing.climate, preferCurrent),
      terrain: mergeText(incoming.terrain, existing.terrain, preferCurrent),
      culture: mergeText(incoming.culture, existing.culture, preferCurrent),
      architecture: mergeText(incoming.architecture, existing.architecture, preferCurrent),
      visualStyle: mergeText(incoming.visualStyle, existing.visualStyle, preferCurrent),
      colorPalette: mergeText(incoming.colorPalette, existing.colorPalette, preferCurrent),
      musicStyle: mergeText(incoming.musicStyle, existing.musicStyle, preferCurrent),
      ambientSound: mergeText(incoming.ambientSound, existing.ambientSound, preferCurrent),
      landmarks: mergeText(incoming.landmarks, existing.landmarks, preferCurrent),
    };
  });

const mergeLocations = (current: WorldLocation[], next: WorldLocation[]): WorldLocation[] =>
  mergeNamedEntities(current, next, (existing, incoming) => {
    const preferCurrent = false;
    return {
      ...existing,
      ...incoming,
      id: existing.id || incoming.id,
      regionId: mergeText(incoming.regionId, existing.regionId, preferCurrent) || undefined,
      name: mergeText(incoming.name, existing.name, preferCurrent),
      type: mergeText(incoming.type, existing.type, preferCurrent),
      summary: mergeText(incoming.summary, existing.summary, preferCurrent),
      visualAnchor: mergeText(incoming.visualAnchor, existing.visualAnchor, preferCurrent),
      storyFunction: mergeText(incoming.storyFunction, existing.storyFunction, preferCurrent),
      bestTime: mergeText(incoming.bestTime, existing.bestTime, preferCurrent),
      mood: mergeText(incoming.mood, existing.mood, preferCurrent),
      musicCue: mergeText(incoming.musicCue, existing.musicCue, preferCurrent),
    };
  });

const mergeHistoricalEvents = (current: WorldHistoricalEvent[], next: WorldHistoricalEvent[]): WorldHistoricalEvent[] =>
  mergeNamedEntities(current, next, (existing, incoming) => {
    const preferCurrent = false;
    return {
      ...existing,
      ...incoming,
      id: existing.id || incoming.id,
      name: mergeText(incoming.name, existing.name, preferCurrent),
      era: mergeText(incoming.era, existing.era, preferCurrent),
      summary: mergeText(incoming.summary, existing.summary, preferCurrent),
      consequences: mergeText(incoming.consequences, existing.consequences, preferCurrent),
      involvedFactionIds: normalizeStringArray(
        preferCurrent && existing.involvedFactionIds.length > 0
          ? existing.involvedFactionIds
          : incoming.involvedFactionIds.length > 0
            ? incoming.involvedFactionIds
            : existing.involvedFactionIds
      ),
      relatedRegionIds: normalizeStringArray(
        preferCurrent && existing.relatedRegionIds.length > 0
          ? existing.relatedRegionIds
          : incoming.relatedRegionIds.length > 0
            ? incoming.relatedRegionIds
            : existing.relatedRegionIds
      ),
    };
  });

const mergeCharacterAnchors = (current: WorldCharacterAnchor[], next: WorldCharacterAnchor[]): WorldCharacterAnchor[] =>
  mergeEntities(current, next, (item) => item.id || item.characterName, (existing, incoming) => {
    const preferCurrent = false;
    return {
      ...existing,
      ...incoming,
      id: existing.id || incoming.id,
      characterName: mergeText(incoming.characterName, existing.characterName, preferCurrent),
      factionId: mergeText(incoming.factionId, existing.factionId, preferCurrent) || undefined,
      homeRegionId: mergeText(incoming.homeRegionId, existing.homeRegionId, preferCurrent) || undefined,
      homeLocationId: mergeText(incoming.homeLocationId, existing.homeLocationId, preferCurrent) || undefined,
      worldviewRole: mergeText(incoming.worldviewRole, existing.worldviewRole, preferCurrent),
      worldviewNeed: mergeText(incoming.worldviewNeed, existing.worldviewNeed, preferCurrent),
      taboo: mergeText(incoming.taboo, existing.taboo, preferCurrent),
      signatureMotif: mergeText(incoming.signatureMotif, existing.signatureMotif, preferCurrent),
    };
  });

const assignStableIds = <T extends MergeableNamedEntity>(items: T[], prefix: string): T[] => {
  const usedIds = new Set<string>();
  return items.map((item, index) => ({
    ...item,
    id: ensureUniqueId(usedIds, item.id || item.name, `${prefix}-${index + 1}`),
  }));
};

const assignStableIdsByKey = <T>(items: T[], prefix: string, getKey: (item: T) => string): T[] => {
  const usedIds = new Set<string>();
  return items.map((item, index) => ({
    ...item,
    id: ensureUniqueId(usedIds, (item as T & { id?: string }).id || getKey(item), `${prefix}-${index + 1}`),
  }));
};

const materializeWorldview = (
  payload: GeneratedWorldviewPayload,
  currentWorldview?: Worldview
): Worldview => {
  const raw = payload?.worldview && typeof payload.worldview === 'object' ? payload.worldview : payload;
  const current = normalizeWorldview(currentWorldview);

  const rawRegions = Array.isArray(payload?.regions) ? payload.regions : Array.isArray(raw?.regions) ? raw.regions : [];
  const rawFactions = Array.isArray(payload?.factions) ? payload.factions : Array.isArray(raw?.factions) ? raw.factions : [];
  const rawRules = Array.isArray(payload?.rules) ? payload.rules : Array.isArray(raw?.rules) ? raw.rules : [];
  const rawEvents = Array.isArray(payload?.historicalEvents)
    ? payload.historicalEvents
    : Array.isArray(raw?.historicalEvents)
      ? raw.historicalEvents
      : [];
  const rawCharacterAnchors = Array.isArray(payload?.characterAnchors)
    ? payload.characterAnchors
    : Array.isArray(raw?.characterAnchors)
      ? raw.characterAnchors
      : [];
  const rawLocations = Array.isArray(payload?.locations)
    ? payload.locations
    : Array.isArray(raw?.locations)
      ? raw.locations
      : [];

  const nextRegions = assignStableIds(rawRegions.map((region) => normalizeRegionDraft(region)), 'region');
  const nextFactions = assignStableIds(rawFactions.map((faction) => normalizeFactionDraft(faction)), 'faction');
  const nextRules = assignStableIds(rawRules.map((rule) => normalizeRuleDraft(rule)), 'rule');

  const regionIds = new Map<string, string>();
  const regionNames = new Map<string, string>();
  nextRegions.forEach((region) => {
    const idKey = normalizeKey(region.id);
    const nameKey = normalizeKey(region.name);
    if (idKey) regionIds.set(idKey, region.id);
    if (nameKey && !regionNames.has(nameKey)) regionNames.set(nameKey, region.id);
  });
  current.regions.forEach((region) => {
    const idKey = normalizeKey(region.id);
    const nameKey = normalizeKey(region.name);
    if (idKey && !regionIds.has(idKey)) regionIds.set(idKey, region.id);
    if (nameKey && !regionNames.has(nameKey)) regionNames.set(nameKey, region.id);
  });

  const factionIds = new Map<string, string>();
  const factionNames = new Map<string, string>();
  nextFactions.forEach((faction) => {
    const idKey = normalizeKey(faction.id);
    const nameKey = normalizeKey(faction.name);
    if (idKey) factionIds.set(idKey, faction.id);
    if (nameKey && !factionNames.has(nameKey)) factionNames.set(nameKey, faction.id);
  });
  current.factions.forEach((faction) => {
    const idKey = normalizeKey(faction.id);
    const nameKey = normalizeKey(faction.name);
    if (idKey && !factionIds.has(idKey)) factionIds.set(idKey, faction.id);
    if (nameKey && !factionNames.has(nameKey)) factionNames.set(nameKey, faction.id);
  });

  const nextLocations = assignStableIds(
    rawLocations.map((location) =>
      normalizeLocationDraft(
        {
          ...location,
          regionId:
            resolveByMap(
              location.regionId ||
                (location as WorldLocation & { regionName?: string; region?: string }).regionName ||
                (location as WorldLocation & { region?: string }).region,
              regionIds,
              regionNames,
            ) ||
            compactText(location.regionId),
        },
        undefined
      )
    ),
    'location'
  );

  const locationIds = new Map<string, string>();
  const locationNames = new Map<string, string>();
  nextLocations.forEach((location) => {
    const idKey = normalizeKey(location.id);
    const nameKey = normalizeKey(location.name);
    if (idKey) locationIds.set(idKey, location.id);
    if (nameKey && !locationNames.has(nameKey)) locationNames.set(nameKey, location.id);
  });
  current.locations.forEach((location) => {
    const idKey = normalizeKey(location.id);
    const nameKey = normalizeKey(location.name);
    if (idKey && !locationIds.has(idKey)) locationIds.set(idKey, location.id);
    if (nameKey && !locationNames.has(nameKey)) locationNames.set(nameKey, location.id);
  });

  const nextEvents = assignStableIds(
    rawEvents.map((event) =>
      normalizeHistoricalEventDraft({
        ...((event as GeneratedWorldHistoricalEventPayload).event &&
        typeof (event as GeneratedWorldHistoricalEventPayload).event === 'object'
          ? (event as GeneratedWorldHistoricalEventPayload).event
          : event),
        involvedFactionIds: normalizeStringArray([
          ...normalizeStringArray(event?.involvedFactionIds),
          ...normalizeStringArray((event as GeneratedWorldHistoricalEventPayload).involvedFactions),
          ...normalizeStringArray((event as GeneratedWorldHistoricalEventPayload).involvedFactionNames),
        ]).map((value) => resolveByMap(value, factionIds, factionNames) || value),
        relatedRegionIds: normalizeStringArray([
          ...normalizeStringArray(event?.relatedRegionIds),
          ...normalizeStringArray((event as GeneratedWorldHistoricalEventPayload).relatedRegions),
          ...normalizeStringArray((event as GeneratedWorldHistoricalEventPayload).relatedRegionNames),
        ]).map((value) => resolveByMap(value, regionIds, regionNames) || value),
      })
    ),
    'event'
  );

  const nextCharacterAnchors = assignStableIdsByKey(
    rawCharacterAnchors.map((anchor) =>
      normalizeCharacterAnchorDraft({
        ...((anchor as GeneratedWorldCharacterAnchorPayload).anchor &&
        typeof (anchor as GeneratedWorldCharacterAnchorPayload).anchor === 'object'
          ? (anchor as GeneratedWorldCharacterAnchorPayload).anchor
          : anchor),
        factionId:
          resolveByMap(
            anchor?.factionId || (anchor as GeneratedWorldCharacterAnchorPayload).factionName,
            factionIds,
            factionNames,
          ) ||
          compactText(anchor?.factionId),
        homeRegionId:
          resolveByMap(
            anchor?.homeRegionId || (anchor as GeneratedWorldCharacterAnchorPayload).homeRegionName,
            regionIds,
            regionNames,
          ) ||
          compactText(anchor?.homeRegionId),
        homeLocationId:
          resolveByMap(
            anchor?.homeLocationId || (anchor as GeneratedWorldCharacterAnchorPayload).homeLocationName,
            locationIds,
            locationNames,
          ) ||
          compactText(anchor?.homeLocationId),
      })
    ),
    'character-anchor',
    (anchor) => anchor.characterName,
  );

  const next = normalizeWorldview({
    ...raw,
    factions: nextFactions,
    rules: nextRules,
    historicalEvents: nextEvents,
    characterAnchors: nextCharacterAnchors,
    regions: nextRegions,
    locations: nextLocations,
  });

  const merged = normalizeWorldview({
    name: mergeText(next.name, current.name),
    concept: mergeText(next.concept, current.concept),
    era: mergeText(next.era, current.era),
    climate: mergeText(next.climate, current.climate),
    techLevel: mergeText(next.techLevel, current.techLevel),
    culturalTone: mergeText(next.culturalTone, current.culturalTone),
    coreConflict: mergeText(next.coreConflict, current.coreConflict),
    consistencyRules: mergeText(next.consistencyRules, current.consistencyRules),
    visualIdentity: mergeText(next.visualIdentity, current.visualIdentity),
    soundtrackDirection: mergeText(next.soundtrackDirection, current.soundtrackDirection),
    map: {
      image: mergeText(current.map.image, next.map.image),
      prompt: mergeText(next.map.prompt, current.map.prompt),
      notes: mergeText(next.map.notes, current.map.notes),
    },
    factions: mergeFactions(current.factions, next.factions),
    rules: mergeRules(current.rules, next.rules),
    historicalEvents: mergeHistoricalEvents(current.historicalEvents, next.historicalEvents),
    characterAnchors: mergeCharacterAnchors(current.characterAnchors, next.characterAnchors),
    regions: mergeRegions(current.regions, next.regions),
    locations: mergeLocations(current.locations, next.locations),
  });

  if (!merged.map.prompt) {
    merged.map.prompt = buildSuggestedWorldMapPrompt(merged);
  }

  return merged;
};

export const generateWorldviewFromStory = async (
  options: GenerateWorldviewFromStoryOptions
): Promise<Worldview> => {
  const storyText = compactText(options.storyText);
  if (!storyText) {
    throw new Error('Story source is empty. Add a project description or episode script first.');
  }

  const model = resolveWorldbuildingModel(options.model);
  const language = compactText(options.language) || 'Chinese';
  const hasExistingWorldview = hasWorldviewContent(options.currentWorldview);

  logScriptProgress(
    hasExistingWorldview
      ? 'Generating worldview draft from story while refining the existing canon...'
      : 'Generating worldview draft from story...'
  );

  const prompt = buildWorldbuildingPrompt({
    ...options,
    storyText,
    language,
  });
  const worldview = await generateStructuredJsonResult<GeneratedWorldviewPayload, Worldview>({
    prompt,
    model,
    temperature: 0.4,
    maxTokens: 8192,
    useStream: true,
    abortSignal: options.abortSignal,
    materialize: (payload) => materializeWorldview(payload, options.currentWorldview),
    isUsable: (result) =>
      hasWorldviewContent(result) &&
      (result.factions.length > 0 ||
        result.rules.length > 0 ||
        result.regions.length > 0 ||
        result.locations.length > 0),
    repairLabel: 'worldview draft with regions, locations, factions, and rules when supported by the story',
    invalidJsonError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.worldviewDraft.invalidJson),
    unusableError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.worldviewDraft.unusable),
  });

  logScriptProgress(
    `Worldview draft generated: ${worldview.regions.length} regions, ${worldview.locations.length} locations, ${worldview.factions.length} factions, ${worldview.rules.length} rules.`
  );

  return worldview;
};

export const generateWorldviewSeedFromStory = async (
  options: GenerateWorldviewSeedOptions
): Promise<Worldview> => {
  const storyText = compactText(options.storyText);
  if (!storyText) {
    throw new Error('Story source is empty. Add a project description or episode script first.');
  }

  const model = resolveWorldbuildingModel(options.model);
  const language = compactText(options.language) || 'Chinese';

  logScriptProgress('Generating worldview seed layer from story...');

  const prompt = buildWorldviewSeedPrompt({
    ...options,
    storyText,
    language,
  });
  const seed = await generateStructuredJsonResult<GeneratedWorldviewPayload, Worldview>({
    prompt,
    model,
    temperature: 0.35,
    maxTokens: 4096,
    useStream: true,
    abortSignal: options.abortSignal,
    materialize: (payload) => materializeWorldview(payload, undefined),
    isUsable: (result) =>
      Boolean(result.name || result.concept || result.coreConflict || result.visualIdentity) &&
      (result.regions.length > 0 || result.factions.length > 0 || result.rules.length > 0),
    repairLabel: 'worldview seed with core fields, regions, factions, and rules',
    invalidJsonError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.worldviewSeed.invalidJson),
    unusableError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.worldviewSeed.unusable),
  });

  const merged = materializeWorldview(seed, options.currentWorldview);
  logScriptProgress(
    `Worldview seed generated: ${merged.regions.length} regions, ${merged.factions.length} factions, ${merged.rules.length} rules.`
  );
  return merged;
};

export const generateWorldFactionsFromStory = async (
  options: GenerateWorldFactionBatchOptions
): Promise<WorldFaction[]> => {
  const storyText = compactText(options.storyText);
  if (!storyText) {
    throw new Error('Story source is empty. Add a project description or episode script first.');
  }

  const normalizedWorldview = normalizeWorldview(options.currentWorldview);
  if (normalizedWorldview.factions.length === 0) {
    return [];
  }

  const model = resolveWorldbuildingModel(options.model);
  const language = compactText(options.language) || 'Chinese';

  logScriptProgress('Generating worldview factions from story...');

  const prompt = buildFactionBatchPrompt({
    ...options,
    storyText,
    currentWorldview: normalizedWorldview,
    language,
  });
  const factionWorldview = await generateStructuredJsonResult<GeneratedWorldviewPayload, Worldview>({
    prompt,
    model,
    temperature: 0.4,
    maxTokens: 4096,
    useStream: true,
    abortSignal: options.abortSignal,
    materialize: (payload) => materializeWorldview(payload, undefined),
    isUsable: (result) => result.factions.length > 0,
    repairLabel: 'faction drafts',
    invalidJsonError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.factionBatch.invalidJson),
    unusableError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.factionBatch.unusable),
  });

  const factions = materializeWorldview(factionWorldview, normalizedWorldview).factions;
  logScriptProgress(`Worldview factions generated: ${factions.length}.`);
  return factions;
};

export const generateWorldRulesFromStory = async (
  options: GenerateWorldRuleBatchOptions
): Promise<WorldRule[]> => {
  const storyText = compactText(options.storyText);
  if (!storyText) {
    throw new Error('Story source is empty. Add a project description or episode script first.');
  }

  const normalizedWorldview = normalizeWorldview(options.currentWorldview);
  if (normalizedWorldview.rules.length === 0) {
    return [];
  }

  const model = resolveWorldbuildingModel(options.model);
  const language = compactText(options.language) || 'Chinese';

  logScriptProgress('Generating worldview rules from story...');

  const prompt = buildRuleBatchPrompt({
    ...options,
    storyText,
    currentWorldview: normalizedWorldview,
    language,
  });
  const ruleWorldview = await generateStructuredJsonResult<GeneratedWorldviewPayload, Worldview>({
    prompt,
    model,
    temperature: 0.35,
    maxTokens: 4096,
    useStream: true,
    abortSignal: options.abortSignal,
    materialize: (payload) => materializeWorldview(payload, undefined),
    isUsable: (result) => result.rules.length > 0,
    repairLabel: 'world rules',
    invalidJsonError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.ruleBatch.invalidJson),
    unusableError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.ruleBatch.unusable),
  });

  const rules = materializeWorldview(ruleWorldview, normalizedWorldview).rules;
  logScriptProgress(`Worldview rules generated: ${rules.length}.`);
  return rules;
};

export const generateWorldLocationSeedsFromStory = async (
  options: GenerateWorldLocationSeedOptions
): Promise<WorldLocation[]> => {
  const storyText = compactText(options.storyText);
  if (!storyText) {
    throw new Error('Story source is empty. Add a project description or episode script first.');
  }

  const normalizedWorldview = normalizeWorldview(options.currentWorldview);
  if (normalizedWorldview.regions.length === 0) {
    return [];
  }

  const model = resolveWorldbuildingModel(options.model);
  const language = compactText(options.language) || 'Chinese';

  logScriptProgress('Generating worldview location seeds from story...');

  const prompt = buildLocationSeedPrompt({
    ...options,
    storyText,
    currentWorldview: normalizedWorldview,
    language,
  });
  const locationWorldview = await generateStructuredJsonResult<GeneratedWorldviewPayload, Worldview>({
    prompt,
    model,
    temperature: 0.4,
    maxTokens: 4096,
    useStream: true,
    abortSignal: options.abortSignal,
    materialize: (payload) => materializeWorldview(payload, undefined),
    isUsable: (result) => result.locations.length > 0,
    repairLabel: 'location seeds',
    invalidJsonError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.locationSeed.invalidJson),
    unusableError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.locationSeed.unusable),
  });

  const locations = materializeWorldview(locationWorldview, normalizedWorldview).locations;
  logScriptProgress(`Worldview location seeds generated: ${locations.length}.`);
  return locations;
};

export const generateWorldHistoricalEventsFromStory = async (
  options: GenerateWorldHistoricalEventBatchOptions
): Promise<WorldHistoricalEvent[]> => {
  const storyText = compactText(options.storyText);
  if (!storyText) {
    throw new Error('Story source is empty. Add a project description or episode script first.');
  }

  const normalizedWorldview = normalizeWorldview(options.currentWorldview);
  if (normalizedWorldview.regions.length === 0 && normalizedWorldview.factions.length === 0) {
    return [];
  }

  const model = resolveWorldbuildingModel(options.model);
  const language = compactText(options.language) || 'Chinese';

  logScriptProgress('Generating worldview historical events from story...');

  const prompt = buildHistoricalEventsPrompt({
    ...options,
    storyText,
    currentWorldview: normalizedWorldview,
    language,
  });
  const eventWorldview = await generateStructuredJsonResult<GeneratedWorldviewPayload, Worldview>({
    prompt,
    model,
    temperature: 0.4,
    maxTokens: 4096,
    useStream: true,
    abortSignal: options.abortSignal,
    materialize: (payload) => materializeWorldview(payload, undefined),
    isUsable: (result) => result.historicalEvents.length > 0,
    repairLabel: 'historical events',
    invalidJsonError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.historicalEventBatch.invalidJson),
    unusableError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.historicalEventBatch.unusable),
  });

  const historicalEvents = materializeWorldview(eventWorldview, normalizedWorldview).historicalEvents;
  logScriptProgress(`Worldview historical events generated: ${historicalEvents.length}.`);
  return historicalEvents;
};

export const generateWorldCharacterAnchorsFromStory = async (
  options: GenerateWorldCharacterAnchorBatchOptions
): Promise<WorldCharacterAnchor[]> => {
  const storyText = compactText(options.storyText);
  if (!storyText) {
    throw new Error('Story source is empty. Add a project description or episode script first.');
  }

  const normalizedWorldview = normalizeWorldview(options.currentWorldview);
  if (
    normalizedWorldview.factions.length === 0 &&
    normalizedWorldview.regions.length === 0 &&
    normalizedWorldview.locations.length === 0
  ) {
    return [];
  }

  const model = resolveWorldbuildingModel(options.model);
  const language = compactText(options.language) || 'Chinese';

  logScriptProgress('Generating worldview character anchors from story...');

  const prompt = buildCharacterAnchorsPrompt({
    ...options,
    storyText,
    currentWorldview: normalizedWorldview,
    language,
  });
  const anchorWorldview = await generateStructuredJsonResult<GeneratedWorldviewPayload, Worldview>({
    prompt,
    model,
    temperature: 0.45,
    maxTokens: 4096,
    useStream: true,
    abortSignal: options.abortSignal,
    materialize: (payload) => materializeWorldview(payload, undefined),
    isUsable: (result) => result.characterAnchors.length > 0,
    repairLabel: 'character anchors',
    invalidJsonError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.characterAnchorBatch.invalidJson),
    unusableError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.characterAnchorBatch.unusable),
  });

  const characterAnchors = materializeWorldview(anchorWorldview, normalizedWorldview).characterAnchors;
  logScriptProgress(`Worldview character anchors generated: ${characterAnchors.length}.`);
  return characterAnchors;
};

export const generateWorldMapDraftFromStory = async (
  options: GenerateWorldMapDraftOptions
): Promise<Worldview['map']> => {
  const storyText = compactText(options.storyText);
  if (!storyText) {
    throw new Error('Story source is empty. Add a project description or episode script first.');
  }

  const model = resolveWorldbuildingModel(options.model);
  const language = compactText(options.language) || 'Chinese';

  logScriptProgress('Generating worldview map prompt from story...');

  const prompt = buildWorldMapPrompt({
    ...options,
    storyText,
    language,
  });
  const mapDraft = await generateStructuredJsonResult<GeneratedWorldMapPayload, Worldview['map']>({
    prompt,
    model,
    temperature: 0.4,
    maxTokens: 4096,
    abortSignal: options.abortSignal,
    materialize: (payload) => materializeMapDraft(payload, options.currentWorldview),
    isUsable: (result) => Boolean(result.prompt || result.notes),
    repairLabel: 'world map prompt draft',
    invalidJsonError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.worldMapDraft.invalidJson),
    unusableError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.worldMapDraft.unusable),
  });

  logScriptProgress('Worldview map prompt generated.');
  return mapDraft;
};

export const generateWorldRegionFromStory = async (
  options: GenerateWorldRegionFromStoryOptions
): Promise<WorldRegion> => {
  const storyText = compactText(options.storyText);
  if (!storyText) {
    throw new Error('Story source is empty. Add a project description or episode script first.');
  }

  const model = resolveWorldbuildingModel(options.model);
  const language = compactText(options.language) || 'Chinese';

  logScriptProgress('Generating worldview region from story...');

  const prompt = buildRegionPrompt({
    ...options,
    storyText,
    language,
  });
  const region = await generateStructuredJsonResult<GeneratedWorldRegionPayload, WorldRegion>({
    prompt,
    model,
    temperature: 0.45,
    maxTokens: 4096,
    abortSignal: options.abortSignal,
    materialize: (payload) => materializeRegionDraft(payload, options.targetRegion),
    isUsable: (result) => Boolean(result.name || result.summary || result.visualStyle),
    repairLabel: 'world region draft',
    invalidJsonError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.regionDraft.invalidJson),
    unusableError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.regionDraft.unusable),
  });

  logScriptProgress(`Worldview region generated: ${region.name || region.id}.`);
  return region;
};

export const generateWorldLocationFromStory = async (
  options: GenerateWorldLocationFromStoryOptions
): Promise<WorldLocation> => {
  const storyText = compactText(options.storyText);
  if (!storyText) {
    throw new Error('Story source is empty. Add a project description or episode script first.');
  }

  const model = resolveWorldbuildingModel(options.model);
  const language = compactText(options.language) || 'Chinese';

  logScriptProgress('Generating worldview location from story...');

  const prompt = buildLocationPrompt({
    ...options,
    storyText,
    language,
  });
  const location = await generateStructuredJsonResult<GeneratedWorldLocationPayload, WorldLocation>({
    prompt,
    model,
    temperature: 0.45,
    maxTokens: 4096,
    abortSignal: options.abortSignal,
    materialize: (payload) =>
      materializeLocationDraft(
        payload,
        options.currentWorldview,
        options.targetLocation,
        options.preferredRegionId
      ),
    isUsable: (result) => Boolean(result.name || result.summary || result.visualAnchor),
    repairLabel: 'world location draft',
    invalidJsonError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.locationDraft.invalidJson),
    unusableError: tw(WORLDVIEW_SERVICE_ERROR_KEYS.locationDraft.unusable),
  });

  logScriptProgress(`Worldview location generated: ${location.name || location.id}.`);
  return location;
};
