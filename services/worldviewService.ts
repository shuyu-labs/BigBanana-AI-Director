import type {
  WorldCharacterAnchor,
  WorldFaction,
  WorldHistoricalEvent,
  WorldLocation,
  WorldRegion,
  WorldRule,
  Worldview,
} from '../core/types';

const normalizeText = (value?: string | null): string => String(value || '').replace(/\s+/g, ' ').trim();

const truncateText = (value: string, maxChars: number): string => {
  const normalized = normalizeText(value);
  if (!normalized) return '';
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, Math.max(0, maxChars - 3)).trim()}...`;
};

const normalizeMultilineText = (value?: string | null): string =>
  String(value || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/[^\S\r\n]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .trim();

const truncateMultilineText = (value: string, maxChars: number): string => {
  const normalized = normalizeMultilineText(value);
  if (!normalized) return '';
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, Math.max(0, maxChars - 3)).trim()}...`;
};

const createId = (prefix: string): string =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

const tokenize = (value: string): string[] => {
  const normalized = normalizeText(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, ' ');
  if (!normalized) return [];

  const segments = normalized.split(/\s+/g).filter(Boolean);
  const tokens = new Set<string>(segments);

  for (const segment of segments) {
    if (/^[\u4e00-\u9fff]+$/u.test(segment) && segment.length > 1) {
      for (let index = 0; index < segment.length - 1; index += 1) {
        tokens.add(segment.slice(index, index + 2));
      }
    }
  }

  return Array.from(tokens);
};

const computeMatchScore = (query: string, candidateName: string, fields: string[]): number => {
  const normalizedQuery = normalizeText(query).toLowerCase();
  const normalizedName = normalizeText(candidateName).toLowerCase();
  if (!normalizedQuery || !normalizedName) return 0;

  let score = 0;
  if (normalizedQuery.includes(normalizedName) || normalizedName.includes(normalizedQuery)) {
    score += 2.5;
  }

  const queryTokens = tokenize(normalizedQuery);
  const candidateTokens = new Set(tokenize([candidateName, ...fields].join(' ')));
  if (queryTokens.length === 0 || candidateTokens.size === 0) {
    return score;
  }

  const overlap = queryTokens.filter((token) => candidateTokens.has(token)).length;
  score += overlap / Math.max(1, queryTokens.length);
  return score;
};

const normalizeStringArray = (value?: string[] | null): string[] =>
  Array.isArray(value)
    ? Array.from(new Set(value.map((item) => normalizeText(item)).filter(Boolean)))
    : [];

const normalizeRegion = (region: Partial<WorldRegion> | null | undefined): WorldRegion => ({
  id: normalizeText(region?.id) || createId('region'),
  name: normalizeText(region?.name),
  summary: normalizeText(region?.summary),
  climate: normalizeText(region?.climate),
  terrain: normalizeText(region?.terrain),
  culture: normalizeText(region?.culture),
  architecture: normalizeText(region?.architecture),
  visualStyle: normalizeText(region?.visualStyle),
  colorPalette: normalizeText(region?.colorPalette),
  musicStyle: normalizeText(region?.musicStyle),
  ambientSound: normalizeText(region?.ambientSound),
  landmarks: normalizeText(region?.landmarks),
});

const normalizeLocation = (location: Partial<WorldLocation> | null | undefined): WorldLocation => ({
  id: normalizeText(location?.id) || createId('location'),
  name: normalizeText(location?.name),
  regionId: normalizeText(location?.regionId) || undefined,
  type: normalizeText(location?.type),
  summary: normalizeText(location?.summary),
  visualAnchor: normalizeText(location?.visualAnchor),
  storyFunction: normalizeText(location?.storyFunction),
  bestTime: normalizeText(location?.bestTime),
  mood: normalizeText(location?.mood),
  musicCue: normalizeText(location?.musicCue),
});

const normalizeFaction = (faction: Partial<WorldFaction> | null | undefined): WorldFaction => ({
  id: normalizeText(faction?.id) || createId('faction'),
  name: normalizeText(faction?.name),
  summary: normalizeText(faction?.summary),
  goals: normalizeText(faction?.goals),
  ideology: normalizeText(faction?.ideology),
  powerBase: normalizeText(faction?.powerBase),
  relationships: normalizeText(faction?.relationships),
  visualStyle: normalizeText(faction?.visualStyle),
  musicStyle: normalizeText(faction?.musicStyle),
});

const normalizeRule = (rule: Partial<WorldRule> | null | undefined): WorldRule => ({
  id: normalizeText(rule?.id) || createId('rule'),
  name: normalizeText(rule?.name),
  summary: normalizeText(rule?.summary),
  scope: normalizeText(rule?.scope),
  impact: normalizeText(rule?.impact),
  exceptions: normalizeText(rule?.exceptions),
});

const normalizeHistoricalEvent = (
  event: Partial<WorldHistoricalEvent> | null | undefined
): WorldHistoricalEvent => ({
  id: normalizeText(event?.id) || createId('event'),
  name: normalizeText(event?.name),
  era: normalizeText(event?.era),
  summary: normalizeText(event?.summary),
  consequences: normalizeText(event?.consequences),
  involvedFactionIds: normalizeStringArray(event?.involvedFactionIds),
  relatedRegionIds: normalizeStringArray(event?.relatedRegionIds),
});

const normalizeCharacterAnchor = (
  anchor: Partial<WorldCharacterAnchor> | null | undefined
): WorldCharacterAnchor => ({
  id: normalizeText(anchor?.id) || createId('character_anchor'),
  characterName: normalizeText(anchor?.characterName),
  factionId: normalizeText(anchor?.factionId) || undefined,
  homeRegionId: normalizeText(anchor?.homeRegionId) || undefined,
  homeLocationId: normalizeText(anchor?.homeLocationId) || undefined,
  worldviewRole: normalizeText(anchor?.worldviewRole),
  worldviewNeed: normalizeText(anchor?.worldviewNeed),
  taboo: normalizeText(anchor?.taboo),
  signatureMotif: normalizeText(anchor?.signatureMotif),
});

export const createEmptyWorldview = (): Worldview => ({
  name: '',
  concept: '',
  era: '',
  climate: '',
  techLevel: '',
  culturalTone: '',
  coreConflict: '',
  consistencyRules: '',
  visualIdentity: '',
  soundtrackDirection: '',
  map: {
    image: '',
    prompt: '',
    notes: '',
  },
  factions: [],
  rules: [],
  historicalEvents: [],
  characterAnchors: [],
  regions: [],
  locations: [],
});

export const normalizeWorldview = (worldview?: Partial<Worldview> | null): Worldview => {
  const base = createEmptyWorldview();

  return {
    ...base,
    name: normalizeText(worldview?.name),
    concept: normalizeText(worldview?.concept),
    era: normalizeText(worldview?.era),
    climate: normalizeText(worldview?.climate),
    techLevel: normalizeText(worldview?.techLevel),
    culturalTone: normalizeText(worldview?.culturalTone),
    coreConflict: normalizeText(worldview?.coreConflict),
    consistencyRules: normalizeText(worldview?.consistencyRules),
    visualIdentity: normalizeText(worldview?.visualIdentity),
    soundtrackDirection: normalizeText(worldview?.soundtrackDirection),
    map: {
      image: normalizeText(worldview?.map?.image),
      prompt: normalizeText(worldview?.map?.prompt),
      notes: normalizeText(worldview?.map?.notes),
    },
    factions: Array.isArray(worldview?.factions) ? worldview!.factions.map(normalizeFaction) : [],
    rules: Array.isArray(worldview?.rules) ? worldview!.rules.map(normalizeRule) : [],
    historicalEvents: Array.isArray(worldview?.historicalEvents)
      ? worldview!.historicalEvents.map(normalizeHistoricalEvent)
      : [],
    characterAnchors: Array.isArray(worldview?.characterAnchors)
      ? worldview!.characterAnchors.map(normalizeCharacterAnchor)
      : [],
    regions: Array.isArray(worldview?.regions) ? worldview!.regions.map(normalizeRegion) : [],
    locations: Array.isArray(worldview?.locations) ? worldview!.locations.map(normalizeLocation) : [],
  };
};

export const createWorldRegionDraft = (): WorldRegion => normalizeRegion({});

export const createWorldLocationDraft = (regionId?: string): WorldLocation =>
  normalizeLocation({ regionId });

export const createWorldFactionDraft = (): WorldFaction => normalizeFaction({});

export const createWorldRuleDraft = (): WorldRule => normalizeRule({});

export const createWorldHistoricalEventDraft = (): WorldHistoricalEvent => normalizeHistoricalEvent({});

export const createWorldCharacterAnchorDraft = (): WorldCharacterAnchor =>
  normalizeCharacterAnchor({});

export const hasWorldviewContent = (worldview?: Partial<Worldview> | null): boolean => {
  const normalized = normalizeWorldview(worldview);
  return Boolean(
    normalized.name ||
      normalized.concept ||
      normalized.era ||
      normalized.climate ||
      normalized.techLevel ||
      normalized.culturalTone ||
      normalized.coreConflict ||
      normalized.consistencyRules ||
      normalized.visualIdentity ||
      normalized.soundtrackDirection ||
      normalized.map.image ||
      normalized.map.prompt ||
      normalized.map.notes ||
      normalized.factions.length > 0 ||
      normalized.rules.length > 0 ||
      normalized.historicalEvents.length > 0 ||
      normalized.characterAnchors.length > 0 ||
      normalized.regions.length > 0 ||
      normalized.locations.length > 0
  );
};

export const getWorldviewStats = (worldview?: Partial<Worldview> | null) => {
  const normalized = normalizeWorldview(worldview);
  const locationsWithRegion = normalized.locations.filter((item) => !!item.regionId).length;

  return {
    hasContent: hasWorldviewContent(normalized),
    hasMap: Boolean(normalized.map.image),
    regionCount: normalized.regions.length,
    locationCount: normalized.locations.length,
    factionCount: normalized.factions.length,
    ruleCount: normalized.rules.length,
    historicalEventCount: normalized.historicalEvents.length,
    characterAnchorCount: normalized.characterAnchors.length,
    linkedLocationCount: locationsWithRegion,
    namedLocationCount: normalized.locations.filter((item) => !!item.name).length,
    namedRegionCount: normalized.regions.filter((item) => !!item.name).length,
  };
};

export const buildSuggestedWorldMapPrompt = (worldview?: Partial<Worldview> | null): string => {
  const normalized = normalizeWorldview(worldview);
  const parts = [
    normalized.name ? `${normalized.name} world atlas / concept map` : 'World atlas / concept map',
    normalized.concept,
    normalized.era ? `era: ${normalized.era}` : '',
    normalized.climate ? `macro climate: ${normalized.climate}` : '',
    normalized.techLevel ? `technology level: ${normalized.techLevel}` : '',
    normalized.visualIdentity ? `visual identity: ${normalized.visualIdentity}` : '',
  ].filter(Boolean);

  const regionText = normalized.regions
    .filter((item) => item.name)
    .slice(0, 6)
    .map((item) => `${item.name}${item.summary ? ` (${truncateText(item.summary, 42)})` : ''}`)
    .join(', ');

  const locationText = normalized.locations
    .filter((item) => item.name)
    .slice(0, 8)
    .map((item) => item.name)
    .join(', ');

  const factionText = normalized.factions
    .filter((item) => item.name)
    .slice(0, 4)
    .map((item) => item.name)
    .join(', ');

  if (regionText) {
    parts.push(`clear regional distinction: ${regionText}`);
  }
  if (locationText) {
    parts.push(`label key locations: ${locationText}`);
  }
  if (factionText) {
    parts.push(`show spheres of influence or route pressure from: ${factionText}`);
  }

  parts.push(
    'Readable worldbuilding map board, atlas layout, clear geography hierarchy, routes, symbols, legends, production concept art, not a cinematic scene still'
  );
  return parts.join(', ');
};

const describeRegion = (region: WorldRegion, maxChars: number = 220): string => {
  const details = [
    region.summary,
    region.climate ? `climate ${region.climate}` : '',
    region.terrain ? `terrain ${region.terrain}` : '',
    region.culture ? `culture ${region.culture}` : '',
    region.architecture ? `architecture ${region.architecture}` : '',
    region.visualStyle ? `visual ${region.visualStyle}` : '',
    region.colorPalette ? `palette ${region.colorPalette}` : '',
    region.musicStyle ? `music ${region.musicStyle}` : '',
    region.ambientSound ? `ambience ${region.ambientSound}` : '',
    region.landmarks ? `landmarks ${region.landmarks}` : '',
  ].filter(Boolean);

  return `${region.name}: ${truncateText(details.join(', '), maxChars)}`;
};

const describeLocation = (
  location: WorldLocation,
  regionName?: string,
  maxChars: number = 220
): string => {
  const details = [
    location.type ? `type ${location.type}` : '',
    location.summary,
    location.visualAnchor ? `visual anchor ${location.visualAnchor}` : '',
    location.storyFunction ? `story function ${location.storyFunction}` : '',
    location.bestTime ? `best light ${location.bestTime}` : '',
    location.mood ? `mood ${location.mood}` : '',
    location.musicCue ? `music cue ${location.musicCue}` : '',
    regionName ? `region ${regionName}` : '',
  ].filter(Boolean);

  return `${location.name}: ${truncateText(details.join(', '), maxChars)}`;
};

const describeFaction = (faction: WorldFaction, maxChars: number = 220): string => {
  const details = [
    faction.summary,
    faction.goals ? `goals ${faction.goals}` : '',
    faction.ideology ? `ideology ${faction.ideology}` : '',
    faction.powerBase ? `base ${faction.powerBase}` : '',
    faction.relationships ? `relations ${faction.relationships}` : '',
    faction.visualStyle ? `visual ${faction.visualStyle}` : '',
    faction.musicStyle ? `music ${faction.musicStyle}` : '',
  ].filter(Boolean);

  return `${faction.name}: ${truncateText(details.join(', '), maxChars)}`;
};

const describeRule = (rule: WorldRule, maxChars: number = 220): string => {
  const details = [
    rule.summary,
    rule.scope ? `scope ${rule.scope}` : '',
    rule.impact ? `impact ${rule.impact}` : '',
    rule.exceptions ? `exceptions ${rule.exceptions}` : '',
  ].filter(Boolean);

  return `${rule.name}: ${truncateText(details.join(', '), maxChars)}`;
};

const describeHistoricalEvent = (
  event: WorldHistoricalEvent,
  factionNameById: Map<string, string>,
  regionNameById: Map<string, string>,
  maxChars: number = 220
): string => {
  const factionNames = event.involvedFactionIds
    .map((id) => factionNameById.get(id))
    .filter((item): item is string => !!item)
    .join(', ');
  const regionNames = event.relatedRegionIds
    .map((id) => regionNameById.get(id))
    .filter((item): item is string => !!item)
    .join(', ');

  const details = [
    event.era ? `era ${event.era}` : '',
    event.summary,
    event.consequences ? `consequences ${event.consequences}` : '',
    factionNames ? `factions ${factionNames}` : '',
    regionNames ? `regions ${regionNames}` : '',
  ].filter(Boolean);

  return `${event.name}: ${truncateText(details.join(', '), maxChars)}`;
};

const describeCharacterAnchor = (
  anchor: WorldCharacterAnchor,
  factionNameById: Map<string, string>,
  regionNameById: Map<string, string>,
  locationNameById: Map<string, string>,
  maxChars: number = 220
): string => {
  const details = [
    anchor.worldviewRole ? `role ${anchor.worldviewRole}` : '',
    anchor.worldviewNeed ? `need ${anchor.worldviewNeed}` : '',
    anchor.taboo ? `taboo ${anchor.taboo}` : '',
    anchor.signatureMotif ? `motif ${anchor.signatureMotif}` : '',
    anchor.factionId ? `faction ${factionNameById.get(anchor.factionId) || anchor.factionId}` : '',
    anchor.homeRegionId ? `home region ${regionNameById.get(anchor.homeRegionId) || anchor.homeRegionId}` : '',
    anchor.homeLocationId
      ? `home location ${locationNameById.get(anchor.homeLocationId) || anchor.homeLocationId}`
      : '',
  ].filter(Boolean);

  return `${anchor.characterName}: ${truncateText(details.join(', '), maxChars)}`;
};

interface BuildWorldviewPromptOptions {
  sceneName?: string;
  focusText?: string;
  mode?: 'structure' | 'visual' | 'shot';
  maxChars?: number;
}

const selectBestMatches = <T,>(
  query: string,
  items: T[],
  getName: (item: T) => string,
  getFields: (item: T) => string[],
  threshold: number = 0.45
): T[] =>
  items
    .map((item) => ({
      item,
      score: computeMatchScore(query, getName(item), getFields(item)),
    }))
    .filter((entry) => entry.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((entry) => entry.item);

export const buildWorldviewPromptBlock = (
  worldview?: Partial<Worldview> | null,
  options: BuildWorldviewPromptOptions = {}
): string => {
  const normalized = normalizeWorldview(worldview);
  if (!hasWorldviewContent(normalized)) {
    return '';
  }

  const mode = options.mode || 'visual';
  const maxChars = options.maxChars || (mode === 'structure' ? 2200 : mode === 'shot' ? 1400 : 1600);
  const query = normalizeText(options.sceneName || options.focusText);
  const regionMap = new Map(normalized.regions.map((region) => [region.id, region]));
  const factionNameById = new Map(normalized.factions.map((faction) => [faction.id, faction.name || faction.id]));
  const regionNameById = new Map(normalized.regions.map((region) => [region.id, region.name || region.id]));
  const locationNameById = new Map(normalized.locations.map((location) => [location.id, location.name || location.id]));

  const matchedLocations = query
    ? selectBestMatches(
        query,
        normalized.locations,
        (location) => location.name,
        (location) => [location.summary, location.visualAnchor, location.storyFunction, location.mood]
      )
    : [];
  const matchedRegions = query
    ? selectBestMatches(
        query,
        normalized.regions,
        (region) => region.name,
        (region) => [region.summary, region.terrain, region.culture, region.architecture, region.landmarks]
      )
    : [];
  const matchedFactions = query
    ? selectBestMatches(
        query,
        normalized.factions,
        (faction) => faction.name,
        (faction) => [faction.summary, faction.goals, faction.ideology, faction.powerBase, faction.relationships]
      )
    : [];

  const matchedRegionIds = new Set<string>([
    ...matchedRegions.map((region) => region.id),
    ...matchedLocations.map((location) => location.regionId).filter((item): item is string => !!item),
  ]);

  const matchedEvents = query
    ? selectBestMatches(
        query,
        normalized.historicalEvents,
        (event) => event.name,
        (event) => [
          event.era,
          event.summary,
          event.consequences,
          ...event.relatedRegionIds.map((id) => regionNameById.get(id) || id),
          ...event.involvedFactionIds.map((id) => factionNameById.get(id) || id),
        ]
      )
    : normalized.historicalEvents.filter(
        (event) =>
          event.relatedRegionIds.some((id) => matchedRegionIds.has(id)) ||
          event.involvedFactionIds.some((id) => matchedFactions.some((faction) => faction.id === id))
      );

  const matchedCharacterAnchors = query
    ? selectBestMatches(
        query,
        normalized.characterAnchors,
        (anchor) => anchor.characterName,
        (anchor) => [
          anchor.worldviewRole,
          anchor.worldviewNeed,
          anchor.taboo,
          anchor.signatureMotif,
          anchor.homeRegionId ? regionNameById.get(anchor.homeRegionId) || anchor.homeRegionId : '',
          anchor.homeLocationId ? locationNameById.get(anchor.homeLocationId) || anchor.homeLocationId : '',
        ]
      )
    : [];

  const worldFacts = [
    normalized.name ? `world name: ${normalized.name}` : '',
    normalized.concept ? `world concept: ${truncateText(normalized.concept, 220)}` : '',
    normalized.era ? `era: ${truncateText(normalized.era, 160)}` : '',
    normalized.climate ? `macro climate: ${truncateText(normalized.climate, 160)}` : '',
    normalized.techLevel ? `technology level: ${truncateText(normalized.techLevel, 160)}` : '',
    normalized.culturalTone ? `cultural tone: ${truncateText(normalized.culturalTone, 180)}` : '',
    normalized.coreConflict ? `core conflict: ${truncateText(normalized.coreConflict, 180)}` : '',
    normalized.consistencyRules ? `continuity rules: ${truncateText(normalized.consistencyRules, 220)}` : '',
    normalized.visualIdentity ? `visual identity: ${truncateText(normalized.visualIdentity, 200)}` : '',
    normalized.soundtrackDirection ? `soundtrack direction: ${truncateText(normalized.soundtrackDirection, 200)}` : '',
  ].filter(Boolean);

  const sections: string[] = ['WORLDVIEW CONTINUITY GUIDE:', ...worldFacts.map((item) => `- ${item}`)];

  if (matchedRegions.length > 0 || matchedLocations.length > 0 || matchedFactions.length > 0) {
    sections.push('Matched canon for the current task:');
    matchedRegions.forEach((region) => {
      sections.push(`- Region: ${describeRegion(region, 180)}`);
    });
    matchedLocations.forEach((location) => {
      const regionName = location.regionId ? regionMap.get(location.regionId)?.name : undefined;
      sections.push(`- Location: ${describeLocation(location, regionName, 180)}`);
    });
    matchedFactions.forEach((faction) => {
      sections.push(`- Faction: ${describeFaction(faction, 180)}`);
    });
  }

  if (mode === 'structure') {
    const rulePreview = normalized.rules
      .filter((rule) => rule.name)
      .slice(0, 5)
      .map((rule) => `- ${describeRule(rule, 180)}`);
    if (rulePreview.length > 0) {
      sections.push('World rules:');
      sections.push(...rulePreview);
    }

    const eventPreview = (matchedEvents.length > 0 ? matchedEvents : normalized.historicalEvents.slice(0, 4))
      .filter((event) => event.name)
      .map((event) => `- ${describeHistoricalEvent(event, factionNameById, regionNameById, 180)}`);
    if (eventPreview.length > 0) {
      sections.push('Historical context:');
      sections.push(...eventPreview);
    }

    const factionPreview = (matchedFactions.length > 0 ? matchedFactions : normalized.factions.slice(0, 4))
      .filter((faction) => faction.name)
      .map((faction) => `- ${describeFaction(faction, 180)}`);
    if (factionPreview.length > 0) {
      sections.push('Major factions:');
      sections.push(...factionPreview);
    }

    const characterPreview = (matchedCharacterAnchors.length > 0
      ? matchedCharacterAnchors
      : normalized.characterAnchors.slice(0, 4))
      .filter((anchor) => anchor.characterName)
      .map(
        (anchor) =>
          `- ${describeCharacterAnchor(anchor, factionNameById, regionNameById, locationNameById, 170)}`
      );
    if (characterPreview.length > 0) {
      sections.push('Character-world anchors:');
      sections.push(...characterPreview);
    }
  } else if (mode === 'visual' || mode === 'shot') {
    const visualRules = normalized.rules
      .filter((rule) => rule.name || rule.summary)
      .slice(0, mode === 'shot' ? 2 : 3)
      .map((rule) => `- ${describeRule(rule, 160)}`);
    if (visualRules.length > 0) {
      sections.push(mode === 'shot' ? 'Critical production rules:' : 'Visual and world rules:');
      sections.push(...visualRules);
    }

    const geographyPreview = (
      matchedLocations.length > 0
        ? matchedLocations
        : normalized.locations.filter((location) => location.name).slice(0, mode === 'shot' ? 2 : 3)
    ).map((location) => {
      const regionName = location.regionId ? regionMap.get(location.regionId)?.name : undefined;
      return `- ${describeLocation(location, regionName, 150)}`;
    });
    if (geographyPreview.length > 0) {
      sections.push('Reusable place anchors:');
      sections.push(...geographyPreview);
    }
  }

  sections.push(
    'Preserve existing names, era, technology level, geography logic, faction logic, and soundtrack mood. Prefer reusing existing entities before inventing new ones.'
  );

  return truncateMultilineText(sections.join('\n'), maxChars);
};
