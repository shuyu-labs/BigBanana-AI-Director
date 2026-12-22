/**
 * 视觉资产生成服务
 * 包含美术指导文档生成、角色/场景视觉提示词生成、图像生成
 */

import { Character, Scene, Prop, AspectRatio, ArtDirection, CharacterTurnaroundPanel, Worldview, ContentBrief } from "../../core/types";
import i18n from '../../locales';
import { addRenderLogWithTokens } from '../renderLogService';
import {
  retryOperation,
  chatCompletion,
  checkApiKey,
  getApiBase,
  getActiveModel,
  getActiveChatModel,
  logScriptProgress,
  parseHttpError,
  parseJsonWithRecovery,
} from './apiCore';
import {
  getStylePrompt,
  getNegativePrompt,
  getSceneNegativePrompt,
} from './promptConstants';
import { compressPromptWithLLM } from './promptCompressionService';
import { inProductionBatch, reserveProductionRequest } from '../productionBudget';
import {
  getImageApiFormat,
  getRequestedImageOutputCount,
  getDefaultImageEndpoint,
  resolveOpenAiImageEndpoint,
  mapAspectRatioToOpenAiImageSize,
} from '../imageModelUtils';
import { pickGeneratedImageCandidate } from '../imageCandidateSelectionService';
import { showLightTip } from '../lightTipService';
import { fetchMediaWithCorsFallback } from '../mediaFetchService';
import {
  blobToDataUrl,
  dataUrlToInlineImagePart,
  normalizeImageBlobToImageBlob,
  normalizeImageDataUrl,
} from './imageDataUrlUtils';
import storyboard9LandscapeRef from '../../images/reference/9-l.png';

const tc = (key: string, options?: Record<string, unknown>) =>
  i18n.t(`common:${key}`, { defaultValue: key, ...options });
import storyboard9PortraitRef from '../../images/reference/9-p.png';
import { DEFAULT_CHAT_MODEL_ID, DEFAULT_IMAGE_MODEL_ID, ImageModelDefinition, ImageResultSelectionMode } from '../../types/model';
import { buildWorldviewPromptBlock } from '../worldviewService';
import { getContentBriefPromptContext } from '../contentPreflightService';

// ============================================
// 美术指导文档生成
// ============================================

/**
 * 生成全局美术指导文档（Art Direction Brief）
 * 在生成任何角色/场景提示词之前调用，为整个项目建立统一的视觉风格基准。
 */
export const generateArtDirection = async (
  title: string,
  genre: string,
  logline: string,
  characters: { name: string; gender: string; age: string; personality: string }[],
  scenes: { location: string; time: string; atmosphere: string }[],
  visualStyle: string,
  language: string = '中文',
  model: string = DEFAULT_CHAT_MODEL_ID,
  worldview?: Worldview,
  abortSignal?: AbortSignal,
  contentBrief?: ContentBrief
): Promise<ArtDirection> => {
  console.log('🎨 generateArtDirection 调用 - 生成全局美术指导文档');
  logScriptProgress('正在生成全局美术指导文档（Art Direction）...');

  const stylePrompt = getStylePrompt(visualStyle);
  const worldviewBlock = buildWorldviewPromptBlock(worldview, {
    mode: 'visual',
    maxChars: 950,
  });

  const prompt = `You are a world-class Art Director for ${visualStyle} productions. 
Your job is to create a unified Art Direction Brief that will guide ALL visual prompt generation for characters, scenes, and shots in a single project. This document ensures perfect visual consistency across every generated image.

## Project Info
- Title: ${title}
- Genre: ${genre}
- Logline: ${logline}
- Visual Style: ${visualStyle} (${stylePrompt})
- Language: ${language}

${getContentBriefPromptContext(contentBrief)}

## Characters
${characters.map((c, i) => `${i + 1}. ${c.name} (${c.gender}, ${c.age}, ${c.personality})`).join('\n')}

## Scenes
${scenes.map((s, i) => `${i + 1}. ${s.location} - ${s.time} - ${s.atmosphere}`).join('\n')}

${worldviewBlock ? `## Existing Worldview Continuity Guide
${worldviewBlock}

Use this guide to keep geography, culture, technology, climate, and audio mood aligned with the established world.
` : ''}

## Your Task
Create a comprehensive Art Direction Brief in JSON format. This brief will be injected into EVERY subsequent visual prompt to ensure all characters and scenes share a unified look and feel.

CRITICAL RULES:
- All descriptions must be specific, concrete, and actionable for image generation AI
- The brief must define a COHESIVE visual world - characters and scenes must look like they belong to the SAME production
- Color palette must be harmonious and genre-appropriate
- Character design rules must ensure all characters share the same art style while being visually distinct from each other
- Output all descriptive text in ${language}

Output ONLY valid JSON with this exact structure:
{
  "colorPalette": {
    "primary": "primary color tone description (e.g., 'deep navy blue with slight purple undertones')",
    "secondary": "secondary color description",
    "accent": "accent/highlight color",
    "skinTones": "skin tone range for characters in this style (e.g., 'warm ivory to golden tan, with soft peach undertones')",
    "saturation": "overall saturation tendency (e.g., 'medium-high, slightly desaturated for cinematic feel')",
    "temperature": "overall color temperature (e.g., 'cool-leaning with warm accent lighting')"
  },
  "characterDesignRules": {
    "proportions": "body proportion style (e.g., '7.5 head-to-body ratio, athletic builds, realistic proportions' or '6 head ratio, stylized anime proportions')",
    "eyeStyle": "unified eye rendering approach (e.g., 'large expressive anime eyes with detailed iris reflections' or 'realistic eye proportions with cinematic catchlights')",
    "lineWeight": "line/edge style (e.g., 'clean sharp outlines with 2px weight' or 'soft edges with no visible outlines, photorealistic blending')",
    "detailLevel": "detail density (e.g., 'high detail on faces and hands, medium on clothing textures, stylized backgrounds')"
  },
  "lightingStyle": "unified lighting approach (e.g., 'three-point cinematic lighting with strong rim light, warm key light from 45-degree angle, cool fill')",
  "textureStyle": "material/texture rendering style (e.g., 'smooth cel-shaded with subtle gradient shading' or 'photorealistic with visible skin pores and fabric weave')",
  "moodKeywords": ["keyword1", "keyword2", "keyword3", "keyword4", "keyword5"],
  "consistencyAnchors": "A single comprehensive paragraph (80-120 words) that serves as the MASTER STYLE REFERENCE. This paragraph will be prepended to every character and scene prompt to anchor the visual style. It should describe: the overall rendering quality, the specific art style fingerprint, color grading approach, lighting philosophy, and the emotional tone of the visuals. Write it as direct instructions to an image generation AI."
}`;

  try {
    const responseText = await retryOperation(
      () => chatCompletion(prompt, model, 0.4, 4096, 'json_object', 600000, abortSignal),
      3,
      2000,
      abortSignal
    );
    const parsed = parseJsonWithRecovery<any>(responseText, {});

    const artDirection: ArtDirection = {
      colorPalette: {
        primary: parsed.colorPalette?.primary || '',
        secondary: parsed.colorPalette?.secondary || '',
        accent: parsed.colorPalette?.accent || '',
        skinTones: parsed.colorPalette?.skinTones || '',
        saturation: parsed.colorPalette?.saturation || '',
        temperature: parsed.colorPalette?.temperature || '',
      },
      characterDesignRules: {
        proportions: parsed.characterDesignRules?.proportions || '',
        eyeStyle: parsed.characterDesignRules?.eyeStyle || '',
        lineWeight: parsed.characterDesignRules?.lineWeight || '',
        detailLevel: parsed.characterDesignRules?.detailLevel || '',
      },
      lightingStyle: parsed.lightingStyle || '',
      textureStyle: parsed.textureStyle || '',
      moodKeywords: Array.isArray(parsed.moodKeywords) ? parsed.moodKeywords : [],
      consistencyAnchors: parsed.consistencyAnchors || '',
    };

    console.log('✅ 全局美术指导文档生成完成:', artDirection.moodKeywords.join(', '));
    logScriptProgress('全局美术指导文档生成完成');
    return artDirection;
  } catch (error: any) {
    console.error('❌ 全局美术指导文档生成失败:', error);
    logScriptProgress('美术指导文档生成失败，将使用默认风格');
    return {
      colorPalette: { primary: '', secondary: '', accent: '', skinTones: '', saturation: '', temperature: '' },
      characterDesignRules: { proportions: '', eyeStyle: '', lineWeight: '', detailLevel: '' },
      lightingStyle: '',
      textureStyle: '',
      moodKeywords: [],
      consistencyAnchors: stylePrompt,
    };
  }
};

// ============================================
// 角色视觉提示词批量生成
// ============================================

/**
 * 批量生成所有角色的视觉提示词（Batch-Aware Generation）
 */
export const generateAllCharacterPrompts = async (
  characters: Character[],
  artDirection: ArtDirection,
  genre: string,
  visualStyle: string,
  language: string = '中文',
  model: string = DEFAULT_CHAT_MODEL_ID,
  worldview?: Worldview,
  abortSignal?: AbortSignal
): Promise<{ visualPrompt: string; negativePrompt: string }[]> => {
  console.log(`🎭 generateAllCharacterPrompts 调用 - 批量生成 ${characters.length} 个角色的视觉提示词`);
  logScriptProgress(`正在批量生成 ${characters.length} 个角色的视觉提示词（风格统一模式）...`);

  const stylePrompt = getStylePrompt(visualStyle);
  const negativePrompt = getNegativePrompt(visualStyle);
  const worldviewBlock = buildWorldviewPromptBlock(worldview, {
    mode: 'visual',
    maxChars: 950,
  });

  if (characters.length === 0) return [];

  const characterList = characters.map((c, i) =>
    `Character ${i + 1} (ID: ${c.id}):
  - Name: ${c.name}
  - Gender: ${c.gender}
  - Age: ${c.age}
  - Personality: ${c.personality}`
  ).join('\n\n');

  const prompt = `You are an expert Art Director and AI prompt engineer for ${visualStyle} style image generation.
You must generate visual prompts for ALL ${characters.length} characters in a SINGLE response, ensuring they share a UNIFIED visual style while being visually distinct from each other.

## GLOBAL ART DIRECTION (MANDATORY - ALL characters MUST follow this)
${artDirection.consistencyAnchors}

### Color Palette
- Primary: ${artDirection.colorPalette.primary}
- Secondary: ${artDirection.colorPalette.secondary}
- Accent: ${artDirection.colorPalette.accent}
- Skin Tones: ${artDirection.colorPalette.skinTones}
- Saturation: ${artDirection.colorPalette.saturation}
- Temperature: ${artDirection.colorPalette.temperature}

### Character Design Rules (APPLY TO ALL)
- Proportions: ${artDirection.characterDesignRules.proportions}
- Eye Style: ${artDirection.characterDesignRules.eyeStyle}
- Line Weight: ${artDirection.characterDesignRules.lineWeight}
- Detail Level: ${artDirection.characterDesignRules.detailLevel}

### Rendering
- Lighting: ${artDirection.lightingStyle}
- Texture: ${artDirection.textureStyle}
- Mood Keywords: ${artDirection.moodKeywords.join(', ')}

${worldviewBlock ? `## WORLDVIEW CONTINUITY
${worldviewBlock}
` : ''}

## Genre: ${genre}
## Technical Quality: ${stylePrompt}

## Characters to Generate
${characterList}

## REQUIRED PROMPT STRUCTURE (for EACH character, output in ${language}):
1. Core Identity: [ethnicity, age, gender, body type - MUST follow proportions rule above]
2. Facial Features: [specific distinguishing features - eyes MUST follow eye style rule, nose, face shape, skin tone MUST use palette skin tones]
3. Hairstyle: [detailed hair description - color, length, style]
4. Clothing: [detailed outfit appropriate for ${genre} genre, colors MUST harmonize with palette]
5. Pose & Expression: [body language and facial expression matching personality]
6. Technical Quality: ${stylePrompt}

## CRITICAL CONSISTENCY RULES:
1. ALL characters MUST share the SAME art style as defined by the Art Direction above.
2. ALL characters' color schemes MUST harmonize within the defined color palette.
3. ALL characters MUST use the SAME proportions: ${artDirection.characterDesignRules.proportions}
4. ALL characters MUST use the SAME line/edge style: ${artDirection.characterDesignRules.lineWeight}
5. ALL characters MUST have the SAME detail density: ${artDirection.characterDesignRules.detailLevel}
6. Each character should be VISUALLY DISTINCT from others through clothing, hair color, accessories, and body language
   - but STYLISTICALLY UNIFIED in rendering quality, detail density, color harmony, and art style.
7. Skin tone descriptions must be from the same tonal family: ${artDirection.colorPalette.skinTones}
8. Sections 1-3 (Core Identity, Facial Features, Hairstyle) are FIXED features for each character for consistency across all variations.

## OUTPUT FORMAT
Output ONLY valid JSON with this structure:
{
  "characters": [
    {
      "id": "character_id",
      "visualPrompt": "single paragraph, comma-separated, 60-90 words, MUST include ${visualStyle} style keywords"
    }
  ]
}

The "characters" array MUST have exactly ${characters.length} items, in the SAME ORDER as the input.
Output ONLY the JSON, no explanations.`;

  try {
    const responseText = await retryOperation(
      () => chatCompletion(prompt, model, 0.4, 4096, 'json_object', 600000, abortSignal),
      3,
      2000,
      abortSignal
    );
    const parsed = parseJsonWithRecovery<any>(responseText, {});

    const results: { visualPrompt: string; negativePrompt: string }[] = [];
    const charResults = Array.isArray(parsed.characters) ? parsed.characters : [];

    for (let i = 0; i < characters.length; i++) {
      const charResult = charResults[i];
      if (charResult && charResult.visualPrompt) {
        results.push({
          visualPrompt: charResult.visualPrompt.trim(),
          negativePrompt: negativePrompt,
        });
        console.log(`  ✅ 角色 ${characters[i].name} 提示词生成成功`);
      } else {
        console.warn(`  ⚠️ 角色 ${characters[i].name} 在批量结果中缺失，将使用后备方案`);
        results.push({
          visualPrompt: '',
          negativePrompt: negativePrompt,
        });
      }
    }

    console.log(`✅ 批量角色视觉提示词生成完成: ${results.filter(r => r.visualPrompt).length}/${characters.length} 成功`);
    logScriptProgress(`角色视觉提示词批量生成完成 (${results.filter(r => r.visualPrompt).length}/${characters.length})`);
    return results;
  } catch (error: any) {
    console.error('❌ 批量角色视觉提示词生成失败:', error);
    logScriptProgress('批量角色提示词生成失败，将回退到逐个生成模式');
    return characters.map(() => ({ visualPrompt: '', negativePrompt: negativePrompt }));
  }
};

// ============================================
// 单个角色/场景视觉提示词生成
// ============================================

/**
 * 生成角色或场景的视觉提示词
 */
export const generateVisualPrompts = async (
  type: 'character' | 'scene' | 'prop',
  data: Character | Scene | Prop,
  genre: string,
  model: string = DEFAULT_CHAT_MODEL_ID,
  visualStyle: string = 'live-action',
  language: string = '中文',
  artDirection?: ArtDirection,
  worldview?: Worldview,
  abortSignal?: AbortSignal
): Promise<{ visualPrompt: string; negativePrompt: string }> => {
  const stylePrompt = getStylePrompt(visualStyle);
  const negativePrompt = type === 'scene'
    ? getSceneNegativePrompt(visualStyle)
    : getNegativePrompt(visualStyle);
  const worldviewBlock = buildWorldviewPromptBlock(worldview, {
    mode: 'visual',
    sceneName:
      type === 'scene'
        ? (data as Scene).location
        : type === 'prop'
          ? (data as Prop).name
          : (data as Character).name,
    maxChars: 900,
  });

  // 构建 Art Direction 注入段落
  const artDirectionBlock = artDirection ? `
## GLOBAL ART DIRECTION (MANDATORY - MUST follow this for visual consistency)
${artDirection.consistencyAnchors}

Color Palette: Primary=${artDirection.colorPalette.primary}, Secondary=${artDirection.colorPalette.secondary}, Accent=${artDirection.colorPalette.accent}
Color Temperature: ${artDirection.colorPalette.temperature}, Saturation: ${artDirection.colorPalette.saturation}
Lighting: ${artDirection.lightingStyle}
Texture: ${artDirection.textureStyle}
Mood Keywords: ${artDirection.moodKeywords.join(', ')}
` : '';
  const worldviewSection = worldviewBlock ? `
## WORLDVIEW CONTINUITY (MANDATORY)
${worldviewBlock}
` : '';

  let prompt: string;

  if (type === 'character') {
    const char = data as Character;
    prompt = `You are an expert AI prompt engineer for ${visualStyle} style image generation.
${artDirectionBlock}
${worldviewSection}
Create a detailed visual prompt for a character with the following structure:

Character Data:
- Name: ${char.name}
- Gender: ${char.gender}
- Age: ${char.age}
- Personality: ${char.personality}

REQUIRED STRUCTURE (output in ${language}):
1. Core Identity: [ethnicity, age, gender, body type${artDirection ? ` - MUST follow proportions: ${artDirection.characterDesignRules.proportions}` : ''}]
2. Facial Features: [specific distinguishing features - eyes${artDirection ? ` (MUST follow eye style: ${artDirection.characterDesignRules.eyeStyle})` : ''}, nose, face shape, skin tone${artDirection ? ` (MUST use skin tones from: ${artDirection.colorPalette.skinTones})` : ''}]
3. Hairstyle: [detailed hair description - color, length, style]
4. Clothing: [detailed outfit appropriate for ${genre} genre${artDirection ? `, colors MUST harmonize with palette: ${artDirection.colorPalette.primary}, ${artDirection.colorPalette.secondary}` : ''}]
5. Pose & Expression: [body language and facial expression matching personality]
6. Technical Quality: ${stylePrompt}

CRITICAL RULES:
- Sections 1-3 are FIXED features for consistency across all variations${artDirection ? `
- MUST follow the Global Art Direction above for style consistency
- Line/edge style: ${artDirection.characterDesignRules.lineWeight}
- Detail density: ${artDirection.characterDesignRules.detailLevel}` : ''}
- Clothing, material choices, and cultural details must remain compatible with the established worldview
- Use specific, concrete visual details
- Output as single paragraph, comma-separated
- MUST include style keywords: ${visualStyle}
- Length: 60-90 words
- Focus on visual details that can be rendered in images

Output ONLY the visual prompt text, no explanations.`;
  } else if (type === 'scene') {
    const scene = data as Scene;
    prompt = `You are an expert cinematographer and AI prompt engineer for ${visualStyle} productions.
${artDirectionBlock}
${worldviewSection}
Create a cinematic scene/environment prompt with this structure:

Scene Data:
- Location: ${scene.location}
- Time: ${scene.time}
- Atmosphere: ${scene.atmosphere}
- Genre: ${genre}

REQUIRED STRUCTURE (output in ${language}):
1. Environment: [detailed location description with architectural/natural elements, props, furniture, vehicles, or objects that tell the story of the space]
2. Lighting: [specific lighting setup${artDirection ? ` - MUST follow project lighting style: ${artDirection.lightingStyle}` : ' - direction, color temperature, quality (soft/hard), key light source'}]
3. Composition: [camera angle (eye-level/low/high), framing rules (rule of thirds/symmetry), depth layers]
4. Atmosphere: [mood, weather, particles in air (fog/dust/rain), environmental effects]
5. Color Palette: [${artDirection ? `MUST use project palette - Primary: ${artDirection.colorPalette.primary}, Secondary: ${artDirection.colorPalette.secondary}, Accent: ${artDirection.colorPalette.accent}, Temperature: ${artDirection.colorPalette.temperature}` : 'dominant colors, color temperature (warm/cool), saturation level'}]
6. Technical Quality: ${stylePrompt}

CRITICAL RULES:
- ⚠️ ABSOLUTELY NO PEOPLE, CHARACTERS, HUMAN FIGURES, OR SILHOUETTES in the scene - this is a PURE ENVIRONMENT/BACKGROUND shot
- The scene must be an EMPTY environment - no humans, no crowds, no pedestrians, no figures in the distance${artDirection ? `
- ⚠️ MUST follow the Global Art Direction above - this scene must visually match the same project as all characters
- Texture/material rendering: ${artDirection.textureStyle}
- Mood: ${artDirection.moodKeywords.join(', ')}` : ''}
- Architecture, props, and atmosphere must stay compatible with the matched region/location lore when provided
- Use professional cinematography terminology
- Specify light sources and direction (e.g., "golden hour backlight from right")
- Include composition guidelines (rule of thirds, leading lines, depth of field)
- You may include environmental storytelling elements (e.g., an abandoned coffee cup, footprints in snow, a parked car) to make the scene feel lived-in without showing people
- Output as single paragraph, comma-separated
- MUST emphasize ${visualStyle} style throughout
- Length: 70-110 words
- Focus on elements that establish mood and cinematic quality

Output ONLY the visual prompt text, no explanations.`;
  } else {
    const prop = data as Prop;
    prompt = `You are an expert prop/product prompt engineer for ${visualStyle} style image generation.
${artDirectionBlock}
${worldviewSection}
Create a cinematic visual prompt for a standalone prop/item.

Prop Data:
- Name: ${prop.name}
- Category: ${prop.category}
- Description: ${prop.description}
- Genre Context: ${genre}

REQUIRED STRUCTURE (output in ${language}):
1. Form & Silhouette: [overall shape, scale cues, distinctive outline]
2. Material & Texture: [material type, micro texture, wear/age details]
3. Color & Finish: [primary/secondary/accent colors, finish level]
4. Craft & Details: [logos, engravings, seams, patterns, moving parts]
5. Presentation: [clean product-shot framing, controlled studio/cinematic lighting]
6. Technical Quality: ${stylePrompt}

CRITICAL RULES:
- Object-only shot, absolutely NO people, NO characters, NO hands
- Material, craftsmanship, and technology level must remain compatible with the established worldview
- Keep identity-defining details concrete and renderable
- Output as single paragraph, comma-separated
- MUST emphasize ${visualStyle} style
- Length: 55-95 words

Output ONLY the visual prompt text, no explanations.`;
  }

  const visualPrompt = await retryOperation(
    () => chatCompletion(prompt, model, 0.5, 1024, undefined, 600000, abortSignal),
    3,
    2000,
    abortSignal
  );

  return {
    visualPrompt: visualPrompt.trim(),
    negativePrompt: negativePrompt
  };
};

// ============================================
// 图像生成
// ============================================

/**
 * 生成图像
 * 使用图像生成API，支持参考图像确保角色和场景一致性
 */
export interface ExtractedPropFields {
  name: string;
  category: string;
  description: string;
  visualPrompt: string;
}

const normalizeExtractedField = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

/**
 * Extract structured prop fields from a freeform user note.
 */
export const extractPropFieldsFromText = async (
  inputText: string,
  options: {
    currentProp?: Partial<Pick<Prop, 'name' | 'category' | 'description' | 'visualPrompt'>>;
    genre?: string;
    model?: string;
    visualStyle?: string;
    language?: string;
    artDirection?: ArtDirection;
    abortSignal?: AbortSignal;
  } = {}
): Promise<ExtractedPropFields> => {
  const {
    currentProp,
    genre = 'Cinematic',
    model = DEFAULT_CHAT_MODEL_ID,
    visualStyle = 'live-action',
    language = '中文',
    artDirection,
    abortSignal,
  } = options;

  const artDirectionBlock = artDirection ? `
## Project Art Direction
- Consistency Anchors: ${artDirection.consistencyAnchors}
- Primary Palette: ${artDirection.colorPalette.primary}
- Secondary Palette: ${artDirection.colorPalette.secondary}
- Accent Palette: ${artDirection.colorPalette.accent}
- Lighting: ${artDirection.lightingStyle}
- Texture: ${artDirection.textureStyle}
- Mood Keywords: ${artDirection.moodKeywords.join(', ')}
` : '';

  const currentPropBlock = currentProp ? `
## Existing Prop Fields
- Name: ${currentProp.name || '(empty)'}
- Category: ${currentProp.category || '(empty)'}
- Description: ${currentProp.description || '(empty)'}
- Visual Prompt: ${currentProp.visualPrompt || '(empty)'}
` : '';

  const prompt = `You are a production designer helping structure a single prop entry for an AI film workflow.

## Task
Read the user note and extract structured fields for ONE prop. The category is free text and must NOT be limited to a fixed taxonomy.

## Output Language
${language}

## Project Context
- Genre: ${genre}
- Visual Style: ${visualStyle}
${artDirectionBlock}
${currentPropBlock}

## User Note
${inputText}

## Requirements
1. Identify the main prop the user is describing. If multiple items appear, focus on the central or most distinctive one.
2. "name" should be concise and specific.
3. "category" should be a short free-text type label such as "法器", "旧式机械", "证物", "祭祀道具", or any other precise label. Do not force it into a predefined list.
4. "description" should summarize what the prop is, its appearance, and story-relevant function in 1-3 sentences.
5. "visualPrompt" should be directly usable for prop image generation, focusing on the object only, with concrete appearance, material, texture, color, scale cues, and distinctive details. No people, no hands, no characters.
6. Infer conservatively from the note and context. Do not invent unrelated plot details.
7. Return empty strings only when the note truly gives nothing useful for that field.

Return JSON only with this exact shape:
{
  "name": "string",
  "category": "string",
  "description": "string",
  "visualPrompt": "string"
}`;

  const responseText = await retryOperation(
    () => chatCompletion(prompt, model, 0.3, 1200, 'json_object', 600000, abortSignal),
    3,
    2000,
    abortSignal
  );

  const parsed = parseJsonWithRecovery<any>(responseText, {});
  return {
    name: normalizeExtractedField(parsed?.name),
    category: normalizeExtractedField(parsed?.category),
    description: normalizeExtractedField(parsed?.description),
    visualPrompt: normalizeExtractedField(parsed?.visualPrompt),
  };
};

type ReferencePackType = 'shot' | 'character' | 'scene' | 'prop' | 'shape' | 'storyboard' | 'turnaround';
type ImageModelRoutingFamily = 'nano-banana' | 'generic';

const referenceImageDataUrlCache = new Map<string, Promise<string>>();

const loadReferenceImageAsDataUrl = async (url: string): Promise<string> => {
  if (!url) {
    throw new Error('Reference image URL is empty.');
  }
  if (url.startsWith('data:')) {
    return normalizeImageDataUrl(url, {
      sourceHint: url,
      dataUrlSubject: 'Reference image data URL',
    });
  }

  const cached = referenceImageDataUrlCache.get(url);
  if (cached) {
    return cached;
  }

  const pending = (async () => {
    const response = await fetchMediaWithCorsFallback(url);
    if (!response.ok) {
      throw new Error(`Failed to load reference image: HTTP ${response.status}`);
    }
    const blob = await response.blob();
    const normalizedBlob = await normalizeImageBlobToImageBlob(blob, {
      sourceHint: url,
      blobSubject: 'Reference asset',
    });
    return blobToDataUrl(normalizedBlob, 'Failed to convert reference image to data URL.');
  })();

  referenceImageDataUrlCache.set(url, pending);

  try {
    return await pending;
  } catch (error) {
    referenceImageDataUrlCache.delete(url);
    throw error;
  }
};

const getTurnaroundLayoutReferenceImage = async (aspectRatio: AspectRatio): Promise<string> => {
  const assetUrl = aspectRatio === '9:16' ? storyboard9PortraitRef : storyboard9LandscapeRef;
  return loadReferenceImageAsDataUrl(assetUrl);
};

const resolveImageModelRoutingFamily = (model: any): ImageModelRoutingFamily => {
  const identity = `${model?.id || ''} ${model?.apiModel || ''} ${model?.name || ''}`.toLowerCase();
  const isNanoBanana =
    identity.includes('gemini-3-pro-image-preview') ||
    identity.includes('gemini-3.1-flash-image-preview') ||
    identity.includes('nano banana') ||
    identity.includes('gemini 3 pro image') ||
    identity.includes('gemini 3.1 flash image');
  return isNanoBanana ? 'nano-banana' : 'generic';
};

const buildImageRoutingPrefix = (
  family: ImageModelRoutingFamily,
  context: {
    hasAnyReference: boolean;
    referencePackType: ReferencePackType;
    hasLayoutTemplateReference: boolean;
    isVariation: boolean;
  }
): string => {
  if (family !== 'nano-banana') {
    return '';
  }

  if (context.isVariation) {
    return `character variation mode.
- Lock face identity from references first.
- Apply outfit change from text prompt while preserving identity, body proportions, and style consistency.`;
  }

  if (!context.hasAnyReference) {
    return `text-driven generation mode.
- Follow the textual prompt precisely for subject, camera, and composition.
- Avoid introducing extra characters or objects not required by the prompt.`;
  }

  if (context.referencePackType === 'character') {
    return `character reference mode.
- Treat provided references as the primary identity anchor.
- Keep face, hair, outfit materials, and body proportions consistent across outputs.`;
  }

  if (context.referencePackType === 'scene') {
    return `scene reference mode.
- Preserve environment layout, lighting logic, atmosphere, and style continuity from references.
- Keep composition coherent with prompt instructions.`;
  }

  if (context.referencePackType === 'prop') {
    return `prop reference mode.
- Preserve prop shape, materials, color, and distinguishing details.
- Do not redesign key prop identity.`;
  }

  if (context.referencePackType === 'storyboard') {
    if (!context.hasLayoutTemplateReference) {
      return `storyboard reference mode.
- No blank layout template reference is provided.
- Use provided references as continuity anchors for scene, character identity, costumes, and props.
- Follow the prompt text exactly for storyboard grid geometry.
- Final rendering style, palette, shading, and lighting must follow the textual prompt and art direction rather than inheriting rendering style from continuity references.`;
    }
    return `storyboard grid reference mode.
- The first reference image is a blank layout template: follow its panel geometry and separator placement exactly.
- Remaining references are continuity anchors for scene, character identity, costumes, and props.
- Ignore the layout template's gray fill, plain outline, lighting, and rendering style; use it only for geometry.
- Final rendering style, palette, shading, and lighting must follow the textual prompt and art direction; references control geometry and continuity only.`;
  }

  if (context.referencePackType === 'turnaround') {
    if (!context.hasLayoutTemplateReference) {
      return `character turnaround sheet mode.
- No blank 3x3 layout template reference is provided.
- Treat provided references as character identity anchors only.
- Follow the prompt text exactly for 3x3 grid geometry while keeping identity consistent across all panels.`;
    }
    return `character turnaround sheet mode.
- The first reference image is a blank 3x3 turnaround layout template: follow its panel geometry and separator placement exactly.
- Remaining references are character identity anchors; keep face, hair, outfit details, body proportions, and accessories consistent.
- Ignore the layout template's gray fill, plain outline, lighting, and rendering style; use it only for geometry.`;
  }

  if (context.referencePackType === 'shape') {
    return `shape reference mode.
- Use references only for silhouette, proportions, and major geometry.
- Do not copy rendering style, color grading, textures, or lighting from references.`;
  }

  return `shot reference mode.
- Prioritize reference continuity for scene, character identity, and prop details.
- Then apply the textual action and camera intent.`;
};

const isLikelyImageRequestValidationError = (detail?: string): boolean => {
  const normalized = String(detail || '').toLowerCase();
  if (!normalized) return false;

  return (
    normalized.includes('invalid parameter') ||
    normalized.includes('invalid param') ||
    normalized.includes('invalid image') ||
    normalized.includes('too many image') ||
    normalized.includes('too many file') ||
    normalized.includes('image count') ||
    (normalized.includes('maximum') && normalized.includes('image')) ||
    (normalized.includes('at most') && normalized.includes('image')) ||
    normalized.includes('multipart') ||
    normalized.includes('form-data')
  );
};

const buildImageApiError = (status: number, backendMessage?: string): Error => {
  const detail = backendMessage?.trim();
  const withDetail = (message: string): string => (detail ? `${message}（接口信息：${detail}）` : message);

  if (status === 400 && isLikelyImageRequestValidationError(detail)) {
    const err: any = new Error(withDetail('图片生成失败：请求参数无效，请检查参考图数量、图片格式或模型配置。'));
    err.status = status;
    err.isPromptModerationLikely = false;
    return err;
  }

  let message: string;
  if (status === 400) {
    message = withDetail('图片生成失败：提示词可能被风控拦截，请修改提示词后重试。');
  } else if (status === 500 || status === 503) {
    message = withDetail('图片生成失败：服务器繁忙，请稍后重试。');
  } else if (status === 429) {
    message = withDetail('图片生成失败：请求过于频繁，请稍后再试。');
  } else {
    message = withDetail(`图片生成失败：接口请求异常（HTTP ${status}）。`);
  }

  const err: any = new Error(message);
  err.status = status;
  err.isPromptModerationLikely = status === 400;
  return err;
};

interface ImagePromptModerationRetryResult {
  optimizedUserPrompt: string;
  optimizedFullPrompt: string;
  changesSummary?: string;
}

interface ImageAutoOptimizedPromptPayload {
  optimizedPrompt: string;
  optimizedFullPrompt: string;
  changesSummary?: string;
}

interface ImagePromptModerationError extends Error {
  status?: number;
  optimizedPrompt?: string;
  optimizedFullPrompt?: string;
  autoOptimized?: boolean;
  isPromptModerationLikely?: boolean;
}

const MAX_IMAGE_PROMPT_CHARS = 5000;
const IMAGE_PROMPT_SOFT_TARGET_CHARS = 4700;
const MAX_SEEDREAM_IMAGE_PROMPT_CHARS = 1600;
const MAX_NEGATIVE_PROMPT_TERMS = 64;
const IMAGE_PROMPT_MODERATION_RETRY_INPUT_CHARS = 4200;
const MAX_AUTO_IMAGE_MODERATION_RETRY_ATTEMPTS = 2;
// Total reference images per request, including any optional layout template image.
const MAX_REFERENCE_IMAGES_PER_REQUEST = 5;
const OPENAI_IMAGE_QUALITY = 'medium';
const OPENAI_IMAGE_OUTPUT_FORMAT = 'png';
const OPENAI_IMAGE_OUTPUT_COMPRESSION = 100;

const normalizeReferenceImageValue = (input?: string): string => String(input || '').trim();

const buildBoundedReferenceImages = (
  referenceImages: string[],
  continuityReferenceImage?: string,
  layoutReferenceImage?: string
): {
  references: string[];
  continuityReferenceImage?: string;
  layoutReferenceImage?: string;
  requestedCount: number;
  droppedCount: number;
} => {
  const normalizedLayout = normalizeReferenceImageValue(layoutReferenceImage);
  const dedupedBase: string[] = [];
  const seenBase = new Set<string>();
  referenceImages.forEach((img) => {
    const normalized = normalizeReferenceImageValue(img);
    if (!normalized || normalized === normalizedLayout || seenBase.has(normalized)) return;
    seenBase.add(normalized);
    dedupedBase.push(normalized);
  });

  const normalizedContinuity = normalizeReferenceImageValue(continuityReferenceImage);
  const hasContinuity = !!normalizedContinuity;
  const baseWithoutContinuity = hasContinuity
    ? dedupedBase.filter((img) => img !== normalizedContinuity)
    : dedupedBase;
  const dynamicReferenceLimit = Math.max(
    0,
    MAX_REFERENCE_IMAGES_PER_REQUEST - (normalizedLayout ? 1 : 0)
  );

  let boundedReferences: string[];
  if (hasContinuity) {
    // Reserve one dynamic slot for continuity and keep it as the final non-layout reference.
    const head = baseWithoutContinuity.slice(0, Math.max(0, dynamicReferenceLimit - 1));
    boundedReferences = dynamicReferenceLimit > 0 ? [...head, normalizedContinuity] : [];
  } else {
    boundedReferences = baseWithoutContinuity.slice(0, dynamicReferenceLimit);
  }

  const requestedDynamicCount =
    dedupedBase.length + (hasContinuity && !dedupedBase.includes(normalizedContinuity) ? 1 : 0);
  const requestedCount = requestedDynamicCount + (normalizedLayout ? 1 : 0);
  const references = normalizedLayout ? [normalizedLayout, ...boundedReferences] : boundedReferences;

  return {
    references,
    continuityReferenceImage: hasContinuity && dynamicReferenceLimit > 0 ? normalizedContinuity : undefined,
    layoutReferenceImage: normalizedLayout || undefined,
    requestedCount,
    droppedCount: Math.max(0, requestedCount - references.length),
  };
};

const normalizePromptWhitespace = (input: string): string =>
  String(input || '')
    .replace(/\r/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const trimPromptForModerationRewrite = (input: string, maxChars: number): string => {
  const chars = Array.from(String(input || '').trim());
  if (chars.length <= maxChars) return chars.join('');
  return `${chars.slice(0, maxChars).join('')}...`;
};

const applyImagePromptModerationHeuristics = (
  input: string,
  options?: { stripReferenceNotes?: boolean }
): string => {
  let output = String(input || '');

  if (options?.stripReferenceNotes) {
    output = output
      .replace(/\bNotes:\s*[^\n]+/gi, '')
      .replace(/备注[:：]\s*[^\n]+/g, '')
      .replace(/[ \t]+\n/g, '\n');
  }

  const replacements: Array<[RegExp, string]> = [
    [/\bPixar\/DreamWorks style\b/gi, 'stylized feature-animation look'],
    [/\bDisney\/Pixar quality\b/gi, 'stylized family-animation quality'],
    [/\bStudio Ghibli\/Makoto Shinkai quality\b/gi, 'cinematic anime-inspired quality'],
    [/\bBlade Runner style\b/gi, 'retro-futuristic neon-noir aesthetic'],
    [/\bRembrandt lighting\b/gi, 'classical dramatic lighting'],
    [/Pixar\/DreamWorks风格/g, '风格化动画电影质感'],
    [/Disney\/Pixar品质/g, '风格化动画电影品质'],
    [/Studio Ghibli品质/g, '电影感动画品质'],
    [/真人实拍电影级动作镜头/g, '电影感紧张场景'],
    [/真人实拍电影质感/g, '电影感概念图'],
    [/8K写实/g, '高细节电影概念图'],
    [/photorealistic/gi, 'cinematic high-detail'],
    [/暴力美学/g, '高压紧张氛围'],
    [/高强度短促杀伐/g, '高压短促对抗感'],
    [/致命击杀/g, '决定性压制'],
    [/快速歼灭/g, '快速压制'],
    [/歼灭/g, '压制'],
    [/击杀/g, '制止'],
    [/杀伐/g, '冲突'],
    [/伏击/g, '潜伏对峙'],
    [/炸开/g, '释放'],
    [/爆发/g, '骤然增强'],
    [/热诱弹/g, '高亮干扰装置'],
    [/高频振动手术刀/g, '高科技手持工具'],
    [/气动拆卸枪/g, '工业拆卸器'],
    [/黑市/g, '地下渠道'],
    [/强制拆卸/g, '高压拆卸'],
    [/枪/g, '器械'],
    [/手术刀/g, '工具'],
    [/同学们/g, '几位成年学生'],
    [/数学教室/g, '大学教室'],
  ];

  replacements.forEach(([pattern, replacement]) => {
    output = output.replace(pattern, replacement);
  });

  return normalizePromptWhitespace(output);
};

const shouldAttemptImagePromptModerationRetry = (error: any): boolean => {
  const status = Number(error?.status);
  const message = String(error?.message || '').toLowerCase();
  if (error?.isPromptModerationLikely) return true;
  if (status === 400 && !isLikelyImageRequestValidationError(message)) return true;
  return (
    !!error?.moderationBlocked ||
    message.includes('风控拦截') ||
    message.includes('moderation') ||
    message.includes('safety') ||
    message.includes('content policy') ||
    message.includes('审核未通过')
  );
};

const buildImageModerationBlockedError = (backendMessage?: string): ImagePromptModerationError => {
  const detail = String(backendMessage || '').trim();
  const err: ImagePromptModerationError = new Error(
    detail
      ? `图片生成失败：提示词可能被风控拦截，请修改提示词后重试。（接口信息：${detail}）`
      : '图片生成失败：提示词可能被风控拦截，请修改提示词后重试。'
  );
  err.status = 400;
  err.isPromptModerationLikely = true;
  (err as any).moderationBlocked = true;
  return err;
};

const buildImageModerationRetryError = (
  baseError: any,
  retryResult: ImagePromptModerationRetryResult,
  attemptCount: number
): ImagePromptModerationError => {
  const lines = [
    `图片生成失败：提示词可能被风控拦截。系统已自动优化 ${attemptCount} 轮，但仍被拦截。`,
  ];

  if (retryResult.changesSummary) {
    lines.push(`优化方向：${retryResult.changesSummary}`);
  }

  lines.push('建议再尝试时优先删除武器/伤害/未成年/知名 IP 风格词，或减少含人物主体的参考图。');

  if (retryResult.optimizedUserPrompt) {
    lines.push('', '建议重试提示词：', retryResult.optimizedUserPrompt);
  }

  const err: ImagePromptModerationError = new Error(lines.join('\n'));
  err.status = Number(baseError?.status) || 400;
  err.isPromptModerationLikely = true;
  err.autoOptimized = true;
  err.optimizedPrompt = retryResult.optimizedUserPrompt;
  err.optimizedFullPrompt = retryResult.optimizedFullPrompt;
  return err;
};

const stripImagePromptMetaSections = (input: string): string => normalizePromptWhitespace(
  String(input || '')
    .replace(/\nReference roles:[\s\S]*?(?=\n\nReference mapping:|\n\nConsistency priorities:|\n\nNEGATIVE PROMPT|\s*$)/i, '')
    .replace(/\nReference mapping:[\s\S]*?(?=\n\nConsistency priorities:|\n\nNEGATIVE PROMPT|\s*$)/i, '')
    .replace(/\nNEGATIVE PROMPT[\s\S]*$/i, '')
);

const buildConservativeImageRetryPrompt = (params: {
  userPrompt: string;
  referencePackType: ReferencePackType;
  fullPrompt?: string;
}): string => {
  const safeUserPrompt = compactTextByWordsAndChars(
    applyImagePromptModerationHeuristics(params.userPrompt),
    120,
    900
  );
  const sanitizedBase = stripImagePromptMetaSections(
    applyImagePromptModerationHeuristics(params.fullPrompt || '', { stripReferenceNotes: true })
  );
  const taskLabelMap: Record<ReferencePackType, string> = {
    shot: 'cinematic still image',
    character: 'character image',
    scene: 'scene/environment image',
    prop: 'prop/item image',
    shape: 'style-controlled image',
    storyboard: 'storyboard contact sheet',
    turnaround: 'character turnaround sheet',
  };

  const lines = [
    `Task: Generate one ${taskLabelMap[params.referencePackType] || 'cinematic still image'}.`,
    'Primary prompt:',
    safeUserPrompt || 'Create a safe, non-graphic cinematic still image with the intended composition and lighting.',
    '',
    'Reference handling:',
    '- Use references only for identity, layout, lighting logic, and non-sensitive visual continuity.',
    '- Ignore story backstory, conflict notes, and non-visual descriptions.',
    '',
    'Safety constraints:',
    '- Keep all people clearly adult-looking.',
    '- Avoid explicit violence, weapons, gore, nudity, political symbols, and named copyrighted character style mimicry.',
    '- Output one cinematic still image without text overlays.',
  ];

  if (sanitizedBase) {
    lines.push('', 'Sanitized continuity context:', compactTextByWordsAndChars(sanitizedBase, 180, 1400));
  }

  return normalizePromptWhitespace(lines.join('\n'));
};

const optimizeImagePromptForModerationRetry = async (params: {
  abortSignal?: AbortSignal;
  userPrompt: string;
  fullPrompt: string;
  negativePrompt?: string;
  referencePackType: ReferencePackType;
  attempt: number;
}): Promise<ImagePromptModerationRetryResult | null> => {
  const isStrictAttempt = params.attempt >= 2;
  const heuristicUserPrompt = isStrictAttempt
    ? compactTextByWordsAndChars(applyImagePromptModerationHeuristics(params.userPrompt), 120, 900)
    : applyImagePromptModerationHeuristics(params.userPrompt);
  const heuristicFullPrompt = isStrictAttempt
    ? buildConservativeImageRetryPrompt(params)
    : applyImagePromptModerationHeuristics(params.fullPrompt, {
        stripReferenceNotes: true,
      });

  const fallbackResult: ImagePromptModerationRetryResult = {
    optimizedUserPrompt: heuristicUserPrompt || normalizePromptWhitespace(params.userPrompt),
    optimizedFullPrompt: heuristicFullPrompt || normalizePromptWhitespace(params.fullPrompt),
    changesSummary: isStrictAttempt
      ? '已进一步压缩为保守安全版提示词，只保留必要构图、光线和身份一致性信息。'
      : '已弱化暴力/敏感表达，移除知名 IP 风格词，并收敛为更中性的电影画面描述。',
  };

  try {
    const activeChatModel = getActiveChatModel();
    const chatModelId = activeChatModel?.apiModel || activeChatModel?.id || DEFAULT_CHAT_MODEL_ID;
    const rewritePrompt = `你是图片生成安全改写助手。一个图片提示词因为 400/安全风控被拦截，需要你在尽量保留画面构图、镜头、灯光、角色一致性和场景锚点的前提下，改写成更稳妥、可再次尝试的版本。

改写规则：
- 删除或弱化：色情、裸露、未成年、血腥、伤害、攻击、击杀、武器、政治人物、政治宣传、知名 IP/艺术家/品牌风格模仿。
- 将直接伤害行为改成“紧张对峙、追逐、压迫感、强光干扰、工业器械、电影化氛围”等安全表达。
- 保留镜头语言、构图、景别、光线、色彩、材质、参考图一致性要求。
- 如果原文出现学生/教室等词，优先改成“成年学生、大学教室、成人课堂”等成年化表达。
- 输出必须简洁、可直接用于再次生成图片。
- 不要输出解释性段落，不要使用 markdown。
${isStrictAttempt ? `- 这是第 ${params.attempt} 轮改写：请更激进地删除剧情背景、武器用途、冲突目的、Notes、Reference mapping 中的叙事信息，只保留必要的视觉信息。` : ''}

请只返回 JSON：
{
  "optimizedUserPrompt": "给用户看的简洁版重试提示词",
  "optimizedFullPrompt": "可直接再次请求图片模型的完整降敏提示词",
  "changesSummary": "一句话说明主要优化方向"
}

原始用户提示词：
${trimPromptForModerationRewrite(params.userPrompt, IMAGE_PROMPT_MODERATION_RETRY_INPUT_CHARS)}

原始完整图片提示词：
${trimPromptForModerationRewrite(params.fullPrompt, IMAGE_PROMPT_MODERATION_RETRY_INPUT_CHARS)}

负面提示词：
${trimPromptForModerationRewrite(params.negativePrompt || '(none)', 1200)}

参考包类型：
${params.referencePackType}

启发式安全改写参考（可继续优化）：
{
  "optimizedUserPrompt": ${JSON.stringify(fallbackResult.optimizedUserPrompt)},
  "optimizedFullPrompt": ${JSON.stringify(fallbackResult.optimizedFullPrompt)},
  "changesSummary": ${JSON.stringify(fallbackResult.changesSummary)}
}`;

    const responseText = await retryOperation(() =>
      chatCompletion(rewritePrompt, chatModelId, 0.2, 1800, 'json_object', undefined, params.abortSignal),
      undefined, undefined, params.abortSignal
    );
    const parsed = parseJsonWithRecovery<Partial<ImagePromptModerationRetryResult>>(responseText, {});
    const optimizedUserPrompt = normalizePromptWhitespace(
      String(parsed.optimizedUserPrompt || fallbackResult.optimizedUserPrompt || '')
    );
    const optimizedFullPrompt = normalizePromptWhitespace(
      String(parsed.optimizedFullPrompt || fallbackResult.optimizedFullPrompt || '')
    );

    if (!optimizedUserPrompt || !optimizedFullPrompt) {
      return fallbackResult;
    }

    return {
      optimizedUserPrompt,
      optimizedFullPrompt,
      changesSummary: normalizePromptWhitespace(
        String(parsed.changesSummary || fallbackResult.changesSummary || '')
      ),
    };
  } catch (error) {
    params.abortSignal?.throwIfAborted();
    console.warn('[ImagePrompt] Moderation retry rewrite failed, falling back to heuristic prompt.', error);
    return fallbackResult;
  }
};

const STYLE_SENSITIVE_LINE_PATTERN =
  /style|visual style|art direction|rendering|render|palette|color grading|color temperature|lighting|texture|material|shading|line quality|line weight|camera|lens|composition|mood|atmosphere|风格|美术|画风|渲染|配色|色彩|色温|光线|灯光|材质|质感|镜头|构图|氛围/i;

const isStyleSensitiveLine = (input: string): boolean =>
  STYLE_SENSITIVE_LINE_PATTERN.test(String(input || ''));

const compactTextByWordsAndChars = (
  input: string,
  maxWords: number,
  maxChars: number
): string => {
  const normalized = normalizePromptWhitespace(input).replace(/\n/g, ' ');
  if (!normalized) return '';

  let candidate = normalized;
  const words = candidate.split(/\s+/).filter(Boolean);
  if (words.length > maxWords) {
    candidate = words.slice(0, maxWords).join(' ');
  }

  const chars = Array.from(candidate);
  if (chars.length > maxChars) {
    candidate = chars.slice(0, maxChars).join('');
  }

  candidate = candidate.replace(/[,\s;:.!?]+$/g, '');
  return candidate.length < normalized.length ? `${candidate}...` : candidate;
};

const compactPanelDescriptionLines = (
  input: string,
  maxWordsPerPanel: number,
  maxCharsPerPanel: number
): string => {
  const panelPattern = /^(\s*Panel\s+\d+[^\-]*-\s*)(.+)$/i;
  return input
    .split('\n')
    .map((line) => {
      const match = line.match(panelPattern);
      if (!match) return line;
      const compacted = compactTextByWordsAndChars(match[2], maxWordsPerPanel, maxCharsPerPanel);
      return `${match[1]}${compacted}`;
    })
    .join('\n');
};

const dedupePromptLines = (input: string): string => {
  const seen = new Set<string>();
  const output: string[] = [];

  input.split('\n').forEach((line) => {
    const key = line.trim().toLowerCase();
    if (!key) {
      output.push(line);
      return;
    }
    if (seen.has(key)) return;
    seen.add(key);
    output.push(line);
  });

  return output.join('\n');
};

const truncatePromptAtBoundary = (
  input: string,
  maxChars: number
): { text: string; wasTruncated: boolean; originalLength: number } => {
  const chars = Array.from(input);
  const originalLength = chars.length;
  if (originalLength <= maxChars) {
    return { text: input, wasTruncated: false, originalLength };
  }

  const hardCut = chars.slice(0, maxChars).join('');
  const boundaries = ['\n\n', '\n', '. ', '; '];
  let best = -1;

  boundaries.forEach((marker) => {
    const idx = hardCut.lastIndexOf(marker);
    if (idx > best) best = idx;
  });

  const minUsefulBoundary = Math.floor(maxChars * 0.6);
  if (best >= minUsefulBoundary) {
    return {
      text: hardCut.slice(0, best).trimEnd(),
      wasTruncated: true,
      originalLength,
    };
  }

  return {
    text: hardCut.trimEnd(),
    wasTruncated: true,
    originalLength,
  };
};

const compactNegativePromptTerms = (
  input: string,
  maxTerms: number = MAX_NEGATIVE_PROMPT_TERMS
): string => {
  const terms = String(input || '')
    .split(/[,;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (terms.length === 0) return '';

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const term of terms) {
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(term);
    if (deduped.length >= maxTerms) break;
  }
  return deduped.join(', ');
};

const compactPromptToMaxChars = (
  input: string,
  maxChars: number,
  options?: {
    skipBoundaryTruncation?: boolean;
    softTargetChars?: number;
    preserveStyleLines?: boolean;
  }
): { text: string; wasCompacted: boolean; wasTruncated: boolean; originalLength: number; finalLength: number } => {
  const original = String(input || '');
  let text = normalizePromptWhitespace(original);
  let wasCompacted = text !== original;
  const skipBoundaryTruncation = !!options?.skipBoundaryTruncation;
  const preserveStyleLines = options?.preserveStyleLines !== false;
  const softTargetChars = Math.max(
    200,
    Math.min(
      Math.floor(options?.softTargetChars || IMAGE_PROMPT_SOFT_TARGET_CHARS),
      Math.max(200, maxChars)
    )
  );

  const getLength = () => Array.from(text).length;

  if (getLength() > softTargetChars) {
    const compacted = compactPanelDescriptionLines(text, 18, 110);
    if (compacted !== text) {
      text = compacted;
      wasCompacted = true;
    }
  }

  if (getLength() > softTargetChars) {
    const compacted = compactPanelDescriptionLines(text, 12, 80);
    if (compacted !== text) {
      text = compacted;
      wasCompacted = true;
    }
  }

  if (getLength() > softTargetChars) {
    const compacted = text
      .split('\n')
      .map((line) => {
        if (Array.from(line).length <= 240) return line;
        if (preserveStyleLines && isStyleSensitiveLine(line)) return line;
        return compactTextByWordsAndChars(line, 42, 220);
      })
      .join('\n');
    if (compacted !== text) {
      text = compacted;
      wasCompacted = true;
    }
  }

  if (getLength() > softTargetChars) {
    const deduped = dedupePromptLines(text);
    if (deduped !== text) {
      text = deduped;
      wasCompacted = true;
    }
  }

  text = normalizePromptWhitespace(text);

  if (skipBoundaryTruncation) {
    const finalLength = Array.from(text).length;
    return {
      text,
      wasCompacted,
      wasTruncated: false,
      originalLength: Array.from(original).length,
      finalLength,
    };
  }

  const bounded = truncatePromptAtBoundary(text, maxChars);
  return {
    text: bounded.text,
    wasCompacted: wasCompacted || bounded.wasTruncated,
    wasTruncated: bounded.wasTruncated,
    originalLength: bounded.originalLength,
    finalLength: Array.from(bounded.text).length,
  };
};

const fitImagePromptToLimit = async (params: {
  abortSignal?: AbortSignal;
  prompt: string;
  maxChars: number;
  softTargetChars: number;
  timeoutMs?: number;
}): Promise<{
  text: string;
  applied: boolean;
  truncated: boolean;
  llmCompressed: boolean;
  originalLength: number;
  finalLength: number;
}> => {
  const originalText = normalizePromptWhitespace(params.prompt);
  const originalLength = Array.from(originalText).length;

  if (originalLength <= params.maxChars) {
    return {
      text: originalText,
      applied: false,
      truncated: false,
      llmCompressed: false,
      originalLength,
      finalLength: originalLength,
    };
  }

  let text = originalText;
  let localCompactionApplied = false;
  let truncated = false;
  let llmCompressed = false;

  const preCompacted = compactPromptToMaxChars(text, params.maxChars, {
    softTargetChars: params.softTargetChars,
    skipBoundaryTruncation: true,
  });
  if (preCompacted.wasCompacted) {
    text = preCompacted.text;
    localCompactionApplied = true;
  }

  if (Array.from(text).length > params.softTargetChars) {
    const llmCompressionResult = await compressPromptWithLLM({
      text,
      maxChars: params.softTargetChars,
      mode: 'image',
      timeoutMs: params.timeoutMs ?? 300000,
      abortSignal: params.abortSignal,
      maxPasses: 3,
    });
    if (llmCompressionResult.compressed) {
      text = normalizePromptWhitespace(llmCompressionResult.text);
      llmCompressed = true;
    }
  }

  const bounded = compactPromptToMaxChars(text, params.maxChars, {
    softTargetChars: params.softTargetChars,
  });
  if (bounded.wasCompacted) {
    text = bounded.text;
    localCompactionApplied = true;
    truncated = bounded.wasTruncated;
  }

  text = normalizePromptWhitespace(text);
  const finalLength = Array.from(text).length;

  return {
    text,
    applied: localCompactionApplied || llmCompressed,
    truncated,
    llmCompressed,
    originalLength,
    finalLength,
  };
};

const countEnglishWords = (text: string): number => {
  const matches = String(text || '').trim().match(/[A-Za-z0-9'-]+/g);
  return matches ? matches.length : 0;
};

const dataUrlToImageFile = (dataUrl: string, filename: string): File | null => {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;

  try {
    const mimeType = match[1];
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new File([bytes], filename, { type: mimeType });
  } catch {
    return null;
  }
};

const extractImagesFromOpenAiResponse = (response: any): string[] => {
  const items = Array.isArray(response?.data) ? response.data : [];
  return items
    .map((item: any) => {
      if (!item) return null;
      if (item.b64_json) {
        const format = item.output_format || OPENAI_IMAGE_OUTPUT_FORMAT;
        return `data:image/${format};base64,${item.b64_json}`;
      }
      if (item.url) {
        return String(item.url);
      }
      return null;
    })
    .filter((image: string | null): image is string => Boolean(image));
};

const isSeedreamImageModel = (
  model?: Pick<ImageModelDefinition, 'id' | 'apiModel' | 'name'> | null
): boolean => {
  const identity = `${model?.id || ''} ${model?.apiModel || ''} ${model?.name || ''}`.toLowerCase();
  return identity.includes('seedream');
};

const getImagePromptCharLimit = (
  model?: ImageModelDefinition | null
): number => (
  isSeedreamImageModel(model) ? MAX_SEEDREAM_IMAGE_PROMPT_CHARS : MAX_IMAGE_PROMPT_CHARS
);

const getImagePromptSoftTargetChars = (maxChars: number): number => {
  const proportionalTarget = Math.floor(maxChars * 0.9);
  const headroomTarget = maxChars - 120;
  return Math.max(200, Math.min(IMAGE_PROMPT_SOFT_TARGET_CHARS, proportionalTarget, headroomTarget));
};

const buildImagePromptCompressionTip = (params: {
  modelName?: string;
  maxChars: number;
  originalLength: number;
  finalLength: number;
  truncated: boolean;
}): string => {
  const modelName = params.modelName?.trim() || tc('当前图片模型');
  const actionText = params.truncated ? tc('自动压缩并截断') : tc('自动压缩');

  if (params.maxChars <= MAX_SEEDREAM_IMAGE_PROMPT_CHARS) {
    return tc('{{modelName}} 提示词超出 {{maxChars}} 字符限制，已{{actionText}}（{{originalLength}} -> {{finalLength}}）。', {
      modelName,
      maxChars: params.maxChars,
      actionText,
      originalLength: params.originalLength,
      finalLength: params.finalLength,
    });
  }

  return tc('{{modelName}} 图片提示词较长，已{{actionText}}（{{originalLength}} -> {{finalLength}}）。', {
    modelName,
    actionText,
    originalLength: params.originalLength,
    finalLength: params.finalLength,
  });
};

const getImageResultSelectionMode = (
  model?: ImageModelDefinition | null
): ImageResultSelectionMode => (
  model?.params?.resultSelectionMode === 'pick-one' ? 'pick-one' : 'first'
);

const resolveGeneratedImageCandidate = async (
  images: string[],
  prompt: string,
  model: ImageModelDefinition | undefined,
  aspectRatio: AspectRatio
): Promise<string> => {
  return pickGeneratedImageCandidate({
    images,
    prompt,
    modelId: model?.id,
    modelName: model?.name,
    aspectRatio,
    selectionMode: getImageResultSelectionMode(model),
  });
};

const materializeGeneratedImageResult = async (image: string): Promise<string> => {
  const normalized = String(image || '').trim();
  if (!normalized) {
    throw new Error('Generated image result is empty.');
  }

  // Persist final image payload as a data URL immediately so saved projects
  // do not depend on expiring signed URLs from third-party providers.
  try {
    return await loadReferenceImageAsDataUrl(normalized);
  } catch (error) {
    console.warn(
      '[ImagePersist] Failed to materialize generated image result, fallback to original URL.',
      error
    );
    showLightTip({
      durationMs: 3200,
      message: tc('图片已生成成功，但本地持久化失败，已暂时保留原始图片链接。'),
    });
    return normalized;
  }
};

export const generateImage = async (
  prompt: string,
  referenceImages: string[] = [],
  aspectRatio: AspectRatio = '16:9',
  isVariation: boolean = false,
  hasTurnaround: boolean = false,
  negativePrompt: string = '',
  options?: {
    /** Cancel preparation and retries, not an already submitted, billable image. */
    abortSignal?: AbortSignal;
    continuityReferenceImage?: string;
    continuityReferenceAnnotation?: string;
    layoutReferenceImage?: string;
    referenceAnnotations?: string[];
    referencePackType?: ReferencePackType;
    onAutoOptimizedPrompt?: (payload: ImageAutoOptimizedPromptPayload) => void | Promise<void>;
  }
): Promise<string> => {
  const startTime = Date.now();
  const boundedReferences = buildBoundedReferenceImages(
    referenceImages,
    options?.continuityReferenceImage,
    options?.layoutReferenceImage
  );
  const effectiveReferenceImages = boundedReferences.references;
  const continuityReferenceImage = boundedReferences.continuityReferenceImage;
  const layoutReferenceImage = boundedReferences.layoutReferenceImage;
  const referencePackType = options?.referencePackType || 'shot';
  const hasAnyReference = effectiveReferenceImages.length > 0;
  const hasLayoutTemplateReference = !!layoutReferenceImage;
  const referenceAnnotations = (options?.referenceAnnotations || [])
    .map((line) => normalizePromptWhitespace(line))
    .filter(Boolean);
  const continuityReferenceAnnotation = normalizePromptWhitespace(
    options?.continuityReferenceAnnotation || ''
  );

  if (boundedReferences.droppedCount > 0) {
    const keptReferenceCount = boundedReferences.references.length;
    const layoutTemplateNote = hasLayoutTemplateReference ? ' (including 1 layout template)' : '';
    console.warn(
      `[Image] Reference images capped at ${MAX_REFERENCE_IMAGES_PER_REQUEST} total${layoutTemplateNote}: ` +
      `${boundedReferences.requestedCount} -> ${keptReferenceCount}`
    );
  }

  const activeImageModel = getActiveModel('image') as ImageModelDefinition | undefined;
  const imageRoutingFamily = resolveImageModelRoutingFamily(activeImageModel);
  const imageModelId = activeImageModel?.apiModel || activeImageModel?.id || DEFAULT_IMAGE_MODEL_ID;
  const imageApiFormat = getImageApiFormat(activeImageModel as any);
  const imageModelEndpointTemplate = activeImageModel?.endpoint || getDefaultImageEndpoint(imageApiFormat, imageModelId);
  const imageModelEndpoint = imageModelEndpointTemplate.replace('{model}', imageModelId);
  const requestedImageCount = getRequestedImageOutputCount(activeImageModel);
  const imagePromptCharLimit = getImagePromptCharLimit(activeImageModel);
  const apiKey = checkApiKey('image', activeImageModel?.id);
  const apiBase = getApiBase('image', activeImageModel?.id);

  try {
    const normalizedUserPrompt = normalizePromptWhitespace(prompt);
    let finalPrompt = normalizedUserPrompt;
    if (hasAnyReference) {
      if (isVariation) {
        finalPrompt = `
Task: Character outfit variation image.
Requested variation:
${normalizedUserPrompt}

Reference constraints (strict):
- Keep face identity, hair, skin tone, and body proportions identical to references.
- Outfit/clothing must follow the requested variation and should be visibly different from reference outfit.
- Keep style, lighting, and rendering quality coherent.
- Do not add unrelated characters, objects, or text overlays.
Output one cinematic still image.`;
      } else {
        const referenceRoleLines = (() => {
          if (effectiveReferenceImages.length === 0) {
            return ['- No explicit reference pack is provided; use text prompt as primary composition source.'];
          }

          if (referencePackType === 'character') {
            const lines = [
              '- All provided images are the SAME character identity references.',
              '- Prioritize face, hair, body proportions, outfit material, and signature accessories.',
            ];
            if (hasTurnaround) {
              lines.push('- Some references are 3x3 turnaround sheets for angle-specific consistency.');
            }
            return lines;
          }

          if (referencePackType === 'scene') {
            return ['- All provided images are scene/environment references.', '- Preserve location layout, atmosphere, and lighting logic.'];
          }

          if (referencePackType === 'prop') {
            return ['- All provided images are prop/item references.', '- Preserve object shape, color, materials, and distinguishing details.'];
          }

          if (referencePackType === 'storyboard') {
            const lines = hasLayoutTemplateReference
              ? [
                '- First image is a blank storyboard layout template.',
                '- Use the first image ONLY for exact panel count, row/column structure, separator placement, and overall grid geometry.',
                '- Ignore the first image\'s gray fill, border color, lighting, and rendering style.',
                '- Remaining images are continuity references for scene, characters, costumes, and props.',
                '- Final rendering style, palette, shading, and lighting must follow the textual prompt and art direction; references control geometry and continuity only.',
              ]
              : [
                '- All provided images are continuity references for scene, characters, costumes, and props.',
                '- No blank layout template is provided; follow the prompt text exactly for storyboard grid geometry.',
                '- Final rendering style, palette, shading, and lighting must follow the textual prompt and art direction rather than inheriting reference rendering style.',
              ];
            if (hasTurnaround) {
              lines.push('- Some continuity references are 3x3 turnaround sheets for angle-specific character consistency.');
            }
            return lines;
          }

          if (referencePackType === 'turnaround') {
            const lines = hasLayoutTemplateReference
              ? [
                '- First image is a blank 3x3 turnaround layout template.',
                '- Use the first image ONLY for exact panel count, row/column structure, separator placement, and overall grid geometry.',
                '- Ignore the first image\'s gray fill, border color, lighting, and rendering style.',
                '- Remaining images are character identity references and must control face, hair, body proportions, costume details, and accessories.',
              ]
              : [
                '- All provided images are character identity references only.',
                '- No blank layout template is provided; follow the prompt text exactly for 3x3 grid geometry.',
                '- Character identity references must control face, hair, body proportions, costume details, and accessories.',
              ];
            if (hasTurnaround) {
              lines.push('- Some identity references may already be turnaround sheets; prioritize the panel matching the requested angle.');
            }
            return lines;
          }

          if (referencePackType === 'shape') {
            return [
              '- All provided images are shape/silhouette references only.',
              '- Use references for contour, proportions, and key geometry anchors only.',
              '- Ignore reference rendering style, color grading, textures, and lighting.'
            ];
          }

          const lines = [
            '- First image: scene/environment reference.',
            '- Next images: character references (base look or variation).',
            '- Remaining images: prop/item references.',
          ];
          if (hasTurnaround) {
            lines.push('- Some character references are 3x3 turnaround sheets.');
          }
          return lines;
        })();
        const taskLabel = referencePackType === 'character'
          ? 'character image'
          : referencePackType === 'scene'
            ? 'scene/environment image'
            : referencePackType === 'prop'
              ? 'prop/item image'
              : referencePackType === 'storyboard'
                ? 'storyboard contact sheet'
              : referencePackType === 'turnaround'
                ? 'character turnaround sheet'
              : referencePackType === 'shape'
                ? 'style-controlled image with shape reference'
                : 'cinematic shot';
        const sceneConsistencyRule = referencePackType === 'shot'
          ? 'Strictly preserve scene visual style, lighting logic, and environment continuity from references.'
          : referencePackType === 'storyboard'
            ? hasLayoutTemplateReference
              ? 'Match the first reference image exactly for storyboard grid geometry while preserving scene continuity from the remaining references.'
              : 'Follow the prompt exactly for storyboard grid geometry while preserving scene continuity from the provided references.'
          : referencePackType === 'turnaround'
            ? hasLayoutTemplateReference
              ? 'Match the first reference image exactly for 3x3 grid geometry while keeping all panels visually coherent and reference-sheet clean.'
              : 'Follow the prompt exactly for 3x3 grid geometry while keeping all panels visually coherent and reference-sheet clean.'
          : referencePackType === 'scene'
            ? 'Strictly preserve scene layout, atmosphere, and lighting logic.'
            : referencePackType === 'shape'
              ? 'Use references only for silhouette and spatial geometry; style and lighting must follow textual prompt.'
            : 'Keep visual style and lighting coherent with prompt and references.';
        const characterConsistencyRule = referencePackType === 'character'
          ? 'Generated character must remain identical to references (face, hair, proportions, outfit details).'
          : referencePackType === 'storyboard'
            ? hasLayoutTemplateReference
              ? 'If characters appear, keep them consistent with the continuity references across every panel; never treat the layout template as a character-style reference.'
              : 'If characters appear, keep them consistent with the provided continuity references across every panel.'
          : referencePackType === 'turnaround'
            ? 'The same character must appear in all 9 panels with identical face, hair, body proportions, outfit details, and accessories; only angle and shot size may vary.'
          : referencePackType === 'shape'
            ? 'If characters appear, keep overall silhouette/proportions aligned with references but rely on prompt for style and materials.'
          : 'If characters appear, match referenced identity exactly (face, hair, proportions, signature details).';
        const propConsistencyRule = referencePackType === 'prop'
          ? 'Props/items must match references exactly (shape, material, color, details).'
          : referencePackType === 'storyboard'
            ? hasLayoutTemplateReference
              ? 'If props/items appear, match the continuity references exactly; the layout template controls panel geometry only.'
              : 'If props/items appear, match the provided continuity references exactly across all panels.'
          : referencePackType === 'turnaround'
            ? hasLayoutTemplateReference
              ? 'If props/accessories appear, keep them consistent across all 9 panels; the layout template controls panel geometry only.'
              : 'If props/accessories appear, keep them consistent across all 9 panels.'
          : referencePackType === 'shape'
            ? 'If props/items appear, preserve major shape cues from references while following prompt-defined style/material treatment.'
          : 'Referenced props/items in shot must match shape, material, color, and details.';
        const styleConsistencyRule = referencePackType === 'storyboard'
          ? hasLayoutTemplateReference
            ? 'Final rendering style, palette, shading, line quality, and lighting must follow the textual prompt and any art direction; the layout template controls geometry only, and continuity references must not override the requested rendering style.'
            : 'Final rendering style, palette, shading, line quality, and lighting must follow the textual prompt and any art direction; use references for continuity only, not as rendering-style overrides.'
          : null;
        const continuityGuide = continuityReferenceImage
          ? '- Last image is continuity reference; preserve transition continuity for identity, lighting, and spatial placement.'
          : null;
        const turnaroundGuide = hasTurnaround
          ? '- If a 3x3 turnaround sheet is present, prioritize panel matching current camera angle.'
          : null;
        const referenceGuides = [
          ...referenceRoleLines,
          continuityGuide,
        ].filter((line): line is string => Boolean(line));
        const referenceMappingBaseIndex = hasLayoutTemplateReference ? 2 : 1;
        const referenceMappingLines =
          referencePackType === 'shot' || referencePackType === 'storyboard'
            ? [
                ...referenceAnnotations.map(
                  (line, index) => `- Reference ${index + referenceMappingBaseIndex}: ${line}`
                ),
                continuityReferenceImage && continuityReferenceAnnotation
                  ? `- Reference ${referenceAnnotations.length + referenceMappingBaseIndex}: ${continuityReferenceAnnotation}`
                  : null,
              ].filter((line): line is string => Boolean(line))
            : [];
        const disambiguationRules =
          (referencePackType === 'shot' || referencePackType === 'storyboard') && referenceMappingLines.length > 0
            ? [
                '- Match each named character, scene, and prop in the prompt to its mapped reference above.',
                '- If one mapped reference contains multiple named characters or props, use the exact names and left-to-right order stated in that reference mapping to identify each subject.',
                '- Never merge two different character references into one face, hairstyle, or outfit.',
                '- Never swap identities between two named subjects inside the same panoramic reference.',
                '- If a character is shown from behind or in profile, still preserve that character\'s mapped hair, silhouette, clothing, and body proportions.',
              ]
            : [];
        const consistencyRules = [
          `- ${sceneConsistencyRule}`,
          styleConsistencyRule ? `- ${styleConsistencyRule}` : null,
          `- ${characterConsistencyRule}`,
          `- ${propConsistencyRule}`,
          ...disambiguationRules,
          turnaroundGuide,
          '- Output one cinematic still image without text overlays.',
        ].filter((line): line is string => Boolean(line));

        finalPrompt = `
Task: Generate a ${taskLabel} using provided references.
Primary prompt:
${normalizedUserPrompt}

Reference roles:
${referenceGuides.join('\n')}

${referenceMappingLines.length > 0 ? `\nReference mapping:\n${referenceMappingLines.join('\n')}\n` : ''}

Consistency priorities:
${consistencyRules.join('\n')}`;
      }
    }

    const modelRoutingPrefix = buildImageRoutingPrefix(imageRoutingFamily, {
      hasAnyReference,
      referencePackType,
      hasLayoutTemplateReference,
      isVariation,
    });
    if (modelRoutingPrefix) {
      finalPrompt = `${modelRoutingPrefix}\n\n${finalPrompt}`;
    }

    const compactNegativePrompt = compactNegativePromptTerms(negativePrompt.trim());
    if (compactNegativePrompt) {
      finalPrompt = `${finalPrompt}

NEGATIVE PROMPT (strictly avoid): ${compactNegativePrompt}`;
    }

    const promptSoftTargetChars = getImagePromptSoftTargetChars(imagePromptCharLimit);
    const promptFitResult = await fitImagePromptToLimit({
      abortSignal: options?.abortSignal,
      prompt: finalPrompt,
      maxChars: imagePromptCharLimit,
      softTargetChars: promptSoftTargetChars,
      timeoutMs: 300000,
    });
    finalPrompt = promptFitResult.text;
    const promptLengthBeforeCompression = promptFitResult.originalLength;

    if (promptFitResult.finalLength > imagePromptCharLimit) {
      throw new Error(
        `Image prompt exceeds ${imagePromptCharLimit} chars after automatic fitting ` +
        `(final=${promptFitResult.finalLength}, softTarget=${promptSoftTargetChars}).`
      );
    }

    const finalPromptLength = promptFitResult.finalLength;
    const promptWasAutoCompressed = promptFitResult.applied;
    if (promptWasAutoCompressed) {
      console.info(
        `[ImagePrompt] Auto fitted for ${imageModelId} ` +
        `${promptLengthBeforeCompression} -> ${finalPromptLength} chars ` +
        `(limit=${imagePromptCharLimit}, softTarget=${promptSoftTargetChars}, ` +
        `llm=${promptFitResult.llmCompressed}, truncated=${promptFitResult.truncated}).`
      );
      showLightTip({
        durationMs: 2600,
        message: buildImagePromptCompressionTip({
          modelName: activeImageModel?.name || imageModelId,
          maxChars: imagePromptCharLimit,
          originalLength: promptLengthBeforeCompression,
          finalLength: finalPromptLength,
          truncated: promptFitResult.truncated,
        }),
      });
    }

    const preparedReferenceImages = hasAnyReference
      ? await Promise.all(effectiveReferenceImages.map((img) => loadReferenceImageAsDataUrl(img)))
      : [];
    const openAiReferenceSources = [...preparedReferenceImages];

    const requestImageWithPrompt = async (requestPrompt: string): Promise<string> => {
      if (imageApiFormat === 'openai') {
        const hasOpenAiReferences = openAiReferenceSources.length > 0;
        const openAiEndpoint = resolveOpenAiImageEndpoint(imageModelEndpoint, hasOpenAiReferences);
        const openAiSize = mapAspectRatioToOpenAiImageSize(aspectRatio, activeImageModel);

        const response = await retryOperation(async () => {
          reserveProductionRequest({ kind: 'image', model: activeImageModel?.id, count: requestedImageCount });
          let res: Response;
          if (hasOpenAiReferences) {
            const files = openAiReferenceSources
              .map((img, index) => dataUrlToImageFile(img, `reference-${index + 1}.png`))
              .filter((file): file is File => Boolean(file));
            if (files.length === 0) {
              throw new Error(tc('图片生成失败：参考图格式无效，请重新上传后重试。'));
            }

            const formData = new FormData();
            formData.append('model', imageModelId);
            formData.append('prompt', requestPrompt);
            formData.append('size', openAiSize);
            formData.append('quality', OPENAI_IMAGE_QUALITY);
            formData.append('output_format', OPENAI_IMAGE_OUTPUT_FORMAT);
            formData.append('output_compression', String(OPENAI_IMAGE_OUTPUT_COMPRESSION));
            formData.append('n', String(requestedImageCount));
            files.forEach(file => formData.append('image[]', file));

            res = await fetch(`${apiBase}${openAiEndpoint}`, {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Accept': '*/*'
              },
              body: formData
            });
          } else {
            const requestBody = {
              model: imageModelId,
              prompt: requestPrompt,
              size: openAiSize,
              quality: OPENAI_IMAGE_QUALITY,
              output_format: OPENAI_IMAGE_OUTPUT_FORMAT,
              output_compression: OPENAI_IMAGE_OUTPUT_COMPRESSION,
              n: requestedImageCount,
            };

            res = await fetch(`${apiBase}${openAiEndpoint}`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
                'Accept': '*/*'
              },
              body: JSON.stringify(requestBody)
            });
          }

          if (!res.ok) {
            const parsedError = await parseHttpError(res);
            const parsedAny: any = parsedError;
            const status = parsedAny.status || res.status;
            throw buildImageApiError(status, parsedError.message);
          }

          return await res.json();
        }, undefined, undefined, options?.abortSignal);

        const openAiImages = extractImagesFromOpenAiResponse(response);
        if (openAiImages.length === 0) {
          throw new Error(tc('图片生成失败：OpenAI Images 未返回有效图片数据。'));
        }

        const selectedOpenAiImage = await resolveGeneratedImageCandidate(
          openAiImages,
          prompt,
          activeImageModel,
          aspectRatio
        );
        return await materializeGeneratedImageResult(selectedOpenAiImage);
      }

      const parts: any[] = [{ text: requestPrompt }];
      const inlineImageParts = preparedReferenceImages
        .map((imgUrl) => dataUrlToInlineImagePart(imgUrl))
        .filter((part): part is { inlineData: { mimeType: string; data: string } } => Boolean(part));

      if (preparedReferenceImages.length > 0 && inlineImageParts.length !== preparedReferenceImages.length) {
        throw new Error(
          `Reference image payload build failed: expected ${preparedReferenceImages.length} inline image parts, got ${inlineImageParts.length}.`
        );
      }

      if (inlineImageParts.length > 0) {
        console.info(
          `[Image] Gemini request attaching ${inlineImageParts.length} reference image(s) for ${referencePackType}.`
        );
        parts.push(...inlineImageParts);
      }

      const requestBody: any = {
        contents: [{
          role: "user",
          parts: parts
        }],
        generationConfig: {
          responseModalities: ["TEXT", "IMAGE"],
          imageConfig: {
            aspectRatio: aspectRatio
          }
        }
      };

      const response = await retryOperation(async () => {
        reserveProductionRequest({ kind: 'image', model: activeImageModel?.id, count: 1 });
        const res = await fetch(`${apiBase}${imageModelEndpoint}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`,
            'Accept': '*/*'
          },
          body: JSON.stringify(requestBody)
        });

        if (!res.ok) {
          const parsedError = await parseHttpError(res);
          const parsedAny: any = parsedError;
          const status = parsedAny.status || res.status;
          throw buildImageApiError(status, parsedError.message);
        }

        return await res.json();
      }, undefined, undefined, options?.abortSignal);

      const candidates = response.candidates || [];
      const geminiImages: string[] = [];
      for (const candidate of candidates) {
        const candidateParts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
        for (const part of candidateParts) {
          if (part.inlineData?.data) {
            geminiImages.push(`data:image/png;base64,${part.inlineData.data}`);
          }
        }
      }

      if (geminiImages.length > 0) {
        const selectedGeminiImage = await resolveGeneratedImageCandidate(
          geminiImages,
          prompt,
          activeImageModel,
          aspectRatio
        );
        return await materializeGeneratedImageResult(selectedGeminiImage);
      }

      const hasSafetyBlock =
        !!response?.promptFeedback?.blockReason ||
        candidates.some((candidate: any) => {
          const finishReason = String(candidate?.finishReason || '').toUpperCase();
          return finishReason.includes('SAFETY') || finishReason.includes('BLOCK');
        });

      if (hasSafetyBlock) {
        const blockDetail = String(response?.promptFeedback?.blockReason || '').trim();
        throw buildImageModerationBlockedError(blockDetail);
      }

      throw new Error(tc('图片生成失败：未返回有效图片数据，请重试或调整提示词。'));
    };

    let moderationRetryResult: ImagePromptModerationRetryResult | null = null;
    let didAutoModerationRetry = false;

    let generatedImageUrl: string | null = null;
    try {
      generatedImageUrl = await requestImageWithPrompt(finalPrompt);
    } catch (initialError: any) {
      if (inProductionBatch() || !shouldAttemptImagePromptModerationRetry(initialError)) {
        throw initialError;
      }

      let retryUserPrompt = normalizedUserPrompt;
      let retryFullPrompt = finalPrompt;
      let lastRetryError: any = initialError;

      for (let retryAttempt = 1; retryAttempt <= MAX_AUTO_IMAGE_MODERATION_RETRY_ATTEMPTS; retryAttempt += 1) {
        options?.abortSignal?.throwIfAborted();
        moderationRetryResult = await optimizeImagePromptForModerationRetry({
          abortSignal: options?.abortSignal,
          userPrompt: retryUserPrompt,
          fullPrompt: retryFullPrompt,
          negativePrompt,
          referencePackType,
          attempt: retryAttempt,
        });

        options?.abortSignal?.throwIfAborted();
        if (!moderationRetryResult?.optimizedFullPrompt) {
          throw lastRetryError;
        }

        retryUserPrompt = moderationRetryResult.optimizedUserPrompt;
        retryFullPrompt = moderationRetryResult.optimizedFullPrompt;
        didAutoModerationRetry = true;

        try {
          await Promise.resolve(
            options?.onAutoOptimizedPrompt?.({
              optimizedPrompt: moderationRetryResult.optimizedUserPrompt,
              optimizedFullPrompt: moderationRetryResult.optimizedFullPrompt,
              changesSummary: moderationRetryResult.changesSummary,
            })
          );
        } catch (callbackError) {
          console.warn('[ImagePrompt] Failed to persist auto-optimized prompt callback.', callbackError);
        }

        showLightTip({
          durationMs: 3200,
          message:
            retryAttempt === 1
              ? '检测到提示词可能触发风控，已自动优化一次并重试。'
              : `首次优化仍被拦截，已进行第 ${retryAttempt} 轮更保守的提示词重试。`,
        });

        try {
          generatedImageUrl = await requestImageWithPrompt(moderationRetryResult.optimizedFullPrompt);
          break;
        } catch (retryError: any) {
          if (!shouldAttemptImagePromptModerationRetry(retryError)) {
            throw retryError;
          }
          lastRetryError = retryError;
          if (retryAttempt >= MAX_AUTO_IMAGE_MODERATION_RETRY_ATTEMPTS) {
            throw buildImageModerationRetryError(retryError, moderationRetryResult, retryAttempt);
          }
        }
      }
    }

    if (!generatedImageUrl) {
      throw new Error(tc('图片生成失败：自动优化重试后仍未返回有效图片。'));
    }

    if (didAutoModerationRetry) {
      showLightTip({
        durationMs: 3600,
        message: tc('图片生成已通过自动优化提示词后重试成功。'),
      });
    }

    addRenderLogWithTokens({
      type: 'keyframe',
      resourceId: 'image-' + Date.now(),
      resourceName: prompt.substring(0, 50) + '...',
      status: 'success',
      model: imageModelId,
      prompt: prompt,
      duration: Date.now() - startTime
    });

    return generatedImageUrl;
  } catch (error: any) {
    options?.abortSignal?.throwIfAborted();
    addRenderLogWithTokens({
      type: 'keyframe',
      resourceId: 'image-' + Date.now(),
      resourceName: prompt.substring(0, 50) + '...',
      status: 'failed',
      model: imageModelId,
      prompt: prompt,
      error: error.message,
      duration: Date.now() - startTime
    });

    throw error;
  }
};

// ============================================
// 角色九宫格造型设计（Turnaround Sheet）
// ============================================

/**
 * 角色九宫格造型设计 - 默认视角布局
 * 覆盖常用的拍摄角度，确保角色从各方向都有参考
 */
const resolveTurnaroundAspectRatio = (): AspectRatio => {
  const preferredOrder: AspectRatio[] = ['16:9', '9:16'];
  const activeImageModel = getActiveModel('image');
  const supportedRatios =
    activeImageModel?.type === 'image'
      ? activeImageModel.params.supportedAspectRatios
      : undefined;

  if (supportedRatios && supportedRatios.length > 0) {
    for (const ratio of preferredOrder) {
      if (supportedRatios.includes(ratio)) {
        return ratio;
      }
    }
    return supportedRatios[0];
  }

  return '16:9';
};

export const CHARACTER_TURNAROUND_LAYOUT = {
  panelCount: 9,
  defaultPanels: [
    { index: 0, viewAngle: '正面', shotSize: '全身', description: '' },
    { index: 1, viewAngle: '正面', shotSize: '半身特写', description: '' },
    { index: 2, viewAngle: '正面', shotSize: '面部特写', description: '' },
    { index: 3, viewAngle: '左侧面', shotSize: '全身', description: '' },
    { index: 4, viewAngle: '右侧面', shotSize: '全身', description: '' },
    { index: 5, viewAngle: '3/4侧面', shotSize: '半身', description: '' },
    { index: 6, viewAngle: '背面', shotSize: '全身', description: '' },
    { index: 7, viewAngle: '仰视', shotSize: '半身', description: '' },
    { index: 8, viewAngle: '俯视', shotSize: '半身', description: '' },
  ],
  viewAngles: ['正面', '左侧面', '右侧面', '3/4左侧', '3/4右侧', '背面', '仰视', '俯视', '斜后方'],
  shotSizes: ['全身', '半身', '半身特写', '面部特写', '大特写'],
  positionLabels: [
    '左上 (Top-Left)', '中上 (Top-Center)', '右上 (Top-Right)',
    '左中 (Middle-Left)', '正中 (Center)', '右中 (Middle-Right)',
    '左下 (Bottom-Left)', '中下 (Bottom-Center)', '右下 (Bottom-Right)'
  ],
};

/**
 * 生成角色九宫格造型描述（AI拆分9个视角）
 * 根据角色信息和视觉提示词，生成9个不同视角的详细描述
 */
export const generateCharacterTurnaroundPanels = async (
  character: Character,
  visualStyle: string,
  artDirection?: ArtDirection,
  language: string = '中文',
  model: string = DEFAULT_CHAT_MODEL_ID,
  abortSignal?: AbortSignal
): Promise<CharacterTurnaroundPanel[]> => {
  console.log(`🎭 generateCharacterTurnaroundPanels - 为角色 ${character.name} 生成九宫格造型视角`);
  logScriptProgress(`正在为角色「${character.name}」生成九宫格造型视角描述...`);

  const stylePrompt = getStylePrompt(visualStyle);

  // 构建 Art Direction 注入
  const artDirectionBlock = artDirection ? `
## GLOBAL ART DIRECTION (MANDATORY)
${artDirection.consistencyAnchors}
Color Palette: Primary=${artDirection.colorPalette.primary}, Secondary=${artDirection.colorPalette.secondary}, Accent=${artDirection.colorPalette.accent}
Character Design: Proportions=${artDirection.characterDesignRules.proportions}, Eye Style=${artDirection.characterDesignRules.eyeStyle}
Lighting: ${artDirection.lightingStyle}, Texture: ${artDirection.textureStyle}
` : '';

  const prompt = `You are a character design director for ${visualStyle}.
Create a 3x3 CHARACTER TURNAROUND plan (9 panels) for the SAME character.

${artDirectionBlock}
Character:
- Name: ${character.name}
- Gender: ${character.gender}
- Age: ${character.age}
- Personality: ${character.personality}
- Visual Description: ${character.visualPrompt || 'Not specified'}

Visual Style: ${visualStyle} (${stylePrompt})

Required panel layout (index 0-8):
0 Top-Left: 正面 / 全身
1 Top-Center: 正面 / 半身特写
2 Top-Right: 正面 / 面部特写
3 Middle-Left: 左侧面 / 全身
4 Center: 右侧面 / 全身
5 Middle-Right: 3/4侧面 / 半身
6 Bottom-Left: 背面 / 全身
7 Bottom-Center: 仰视 / 半身
8 Bottom-Right: 俯视 / 半身

Output JSON only:
{
  "panels": [
    { "index": 0, "viewAngle": "正面", "shotSize": "全身", "description": "..." }
  ]
}

Rules:
- Exactly 9 panels, index 0-8 in order
- Keep face/hair/body/clothing/accessories consistent across all panels
- description must be one concise English sentence (10-30 words) with key visible details for that angle`;

  try {
    const buildPanels = (parsed: any): CharacterTurnaroundPanel[] => {
      const built: CharacterTurnaroundPanel[] = [];
      const rawPanels = Array.isArray(parsed.panels) ? parsed.panels : [];
      for (let i = 0; i < 9; i++) {
        const raw = rawPanels[i];
        if (raw) {
          built.push({
            index: i,
            viewAngle: String(raw.viewAngle || CHARACTER_TURNAROUND_LAYOUT.defaultPanels[i].viewAngle).trim(),
            shotSize: String(raw.shotSize || CHARACTER_TURNAROUND_LAYOUT.defaultPanels[i].shotSize).trim(),
            description: String(raw.description || '').trim(),
          });
        } else {
          built.push({
            ...CHARACTER_TURNAROUND_LAYOUT.defaultPanels[i],
            description: `${character.visualPrompt || character.name}, ${CHARACTER_TURNAROUND_LAYOUT.defaultPanels[i].viewAngle} view, ${CHARACTER_TURNAROUND_LAYOUT.defaultPanels[i].shotSize}`,
          });
        }
      }
      return built;
    };

    const validatePanels = (items: CharacterTurnaroundPanel[]): string | null => {
      if (items.length !== 9) return `panels 数量错误（${items.length}）`;
      for (const p of items) {
        if (!p.viewAngle || !p.shotSize || !p.description) {
          return `panel ${p.index} 字段缺失`;
        }
        const words = countEnglishWords(p.description);
        if (words < 10 || words > 30) {
          return `panel ${p.index} description 词数为 ${words}，要求 10-30`;
        }
      }
      return null;
    };

    const responseText = await retryOperation(
      () => chatCompletion(prompt, model, 0.4, 4096, 'json_object', 600000, abortSignal),
      3,
      2000,
      abortSignal
    );
    let parsed = parseJsonWithRecovery<any>(responseText, {});
    let panels = buildPanels(parsed);
    let validationError = validatePanels(panels);

    if (validationError) {
      const repairPrompt = `${prompt}

Your previous output failed validation (${validationError}).
Rewrite and output JSON again with these strict rules:
1) panels must be exactly 9 items (index 0-8 in order)
2) each panel must include non-empty viewAngle, shotSize, description
3) each description must be ONE English sentence, 10-30 words
4) output JSON only, no explanation`;
      const repairedText = await retryOperation(
        () => chatCompletion(repairPrompt, model, 0.3, 4096, 'json_object', 600000, abortSignal),
        3,
        2000,
        abortSignal
      );
      parsed = parseJsonWithRecovery<any>(repairedText, {});
      panels = buildPanels(parsed);
      validationError = validatePanels(panels);
      if (validationError) {
        throw new Error(tc('角色九宫格视角描述校验失败：{{message}}', {
          message: validationError,
        }));
      }
    }

    console.log(`✅ 角色 ${character.name} 九宫格造型视角描述生成完成`);
    logScriptProgress(`角色「${character.name}」九宫格视角描述生成完成`);
    return panels;
  } catch (error: any) {
    console.error(`❌ 角色 ${character.name} 九宫格视角描述生成失败:`, error);
    logScriptProgress(`角色「${character.name}」九宫格视角描述生成失败`);
    throw error;
  }
};

/**
 * 生成角色九宫格造型图片
 * 将9个视角描述合成为一张3x3九宫格图片
 */
export const generateCharacterTurnaroundImage = async (
  character: Character,
  panels: CharacterTurnaroundPanel[],
  visualStyle: string,
  referenceImage?: string,
  artDirection?: ArtDirection,
  aspectRatio?: AspectRatio,
  options?: {
    onAutoOptimizedPrompt?: (optimizedPrompt: string) => void | Promise<void>;
  }
): Promise<string> => {
  console.log(`🖼️ generateCharacterTurnaroundImage - 为角色 ${character.name} 生成九宫格造型图片`);
  logScriptProgress(`正在为角色「${character.name}」生成九宫格造型图片...`);

  const turnaroundAspectRatio = aspectRatio || resolveTurnaroundAspectRatio();
  const stylePrompt = getStylePrompt(visualStyle);
  const characterSummary = character.visualPrompt || `${character.gender}, ${character.age}, ${character.personality}`;
  let layoutReferenceImage: string | undefined;

  try {
    layoutReferenceImage = await getTurnaroundLayoutReferenceImage(turnaroundAspectRatio);
  } catch (error) {
    console.warn(
      `[Turnaround] Failed to load 3x3 layout reference for ${turnaroundAspectRatio}:`,
      error
    );
  }

  // 构建九宫格图片生成提示词
  const panelDescriptions = panels.map((p, idx) => {
    const position = CHARACTER_TURNAROUND_LAYOUT.positionLabels[idx];
    return `Panel ${idx + 1} (${position}): [${p.viewAngle} / ${p.shotSize}] - ${p.description}`;
  }).join('\n');

  const artDirectionSuffix = artDirection
    ? `\nArt Direction: ${artDirection.consistencyAnchors}\nLighting: ${artDirection.lightingStyle}\nTexture: ${artDirection.textureStyle}`
    : '';

  const referenceProtocolBlock = layoutReferenceImage
    ? `Reference image protocol:
- One provided reference image is a blank 3x3 turnaround layout template.
- Follow that template EXACTLY for panel count, row/column structure, panel borders, separator placement, and panel order.
- Use the template ONLY for grid geometry. Ignore its gray fill, simple outline, lighting, and rendering style.
- Any additional reference images are character identity references only.
- Every cell must contain the SAME character; never leave empty cells or placeholder cells.`
    : '';

  const prompt = `${referenceProtocolBlock ? `${referenceProtocolBlock}\n\n` : ''}Create ONE character turnaround/reference sheet in a 3x3 grid (9 equal panels with thin white separators).
All panels must show the SAME character; only view angle and camera distance change.

Visual Style: ${visualStyle} (${stylePrompt})
Character: ${character.name} - ${characterSummary}

Panels (left to right, top to bottom):
${panelDescriptions}

Constraints:
- Output one single 3x3 grid image only
- Exact layout = 3 rows x 3 columns and exactly 9 panels total
- Keep face, hair, body, clothing, and accessories consistent across all panels
- Keep lighting/color style consistent and use a clean neutral background
- All panel sizes must be identical; no merged cells, no oversized cells, no inset cells
- Do NOT create 7-panel or 8-panel layouts, blank panels, missing panels, or irregular collages
- Each panel should be clear, reference-quality, and well composed${artDirectionSuffix}

Top priority: the character must look like the same person in all 9 panels.`;

  const negativePrompt = '7-panel grid, seven-panel grid, 8-panel grid, eight-panel grid, 2x2 grid, 2x3 grid, missing panel, blank panel, merged panels, unequal panel sizes, collage, multiple different characters, character identity drift, text, subtitles, logo, watermark';

  // 收集参考图片
  const referenceImages: string[] = [];
  if (referenceImage) {
    referenceImages.push(referenceImage);
  } else if (character.referenceImage) {
    referenceImages.push(character.referenceImage);
  }

  try {
    const imageUrl = await generateImage(
      prompt,
      referenceImages,
      turnaroundAspectRatio,
      false,
      false,
      negativePrompt,
      {
        layoutReferenceImage,
        referencePackType: 'turnaround',
        onAutoOptimizedPrompt: options?.onAutoOptimizedPrompt
          ? ({ optimizedPrompt }) => options.onAutoOptimizedPrompt?.(optimizedPrompt)
          : undefined,
      }
    );
    console.log(`✅ 角色 ${character.name} 九宫格造型图片生成完成`);
    logScriptProgress(`角色「${character.name}」九宫格造型图片生成完成`);
    return imageUrl;
  } catch (error: any) {
    console.error(`❌ 角色 ${character.name} 九宫格造型图片生成失败:`, error);
    logScriptProgress(`角色「${character.name}」九宫格造型图片生成失败`);
    throw error;
  }
};

/**
 * 生成角色三视图参考图
 * 左侧为正面/侧面/背面全身，右侧为人物近景肖像
 */
export const generateCharacterThreeViewImage = async (
  character: Character,
  visualStyle: string,
  referenceImage?: string,
  artDirection?: ArtDirection,
  aspectRatio?: AspectRatio,
  options?: {
    onAutoOptimizedPrompt?: (optimizedPrompt: string) => void | Promise<void>;
  }
): Promise<string> => {
  console.log(`🧭 generateCharacterThreeViewImage - 为角色 ${character.name} 生成三视图参考图`);
  logScriptProgress(`正在为角色「${character.name}」生成三视图参考图...`);

  const targetAspectRatio = aspectRatio || resolveTurnaroundAspectRatio();
  const stylePrompt = getStylePrompt(visualStyle);
  const characterSummary = character.visualPrompt || `${character.gender}, ${character.age}, ${character.personality}`;

  const artDirectionSuffix = artDirection
    ? `\nArt Direction: ${artDirection.consistencyAnchors}\nLighting: ${artDirection.lightingStyle}\nTexture: ${artDirection.textureStyle}`
    : '';

  const prompt = `Create ONE clean character reference sheet for the SAME character.
Use a wide editorial layout inspired by professional casting sheets and costume reference boards.

Layout requirements:
- Left side: 3 aligned full-body views of the same character in this exact order: front view, side profile view, back view
- Right side: 1 larger head-and-shoulders beauty portrait of the same character
- Keep all four views on the same neutral studio background with balanced spacing
- All full-body figures must show the complete body from head to toe, standing naturally, with feet fully visible

Visual Style: ${visualStyle} (${stylePrompt})
Character: ${character.name} - ${characterSummary}

Constraints:
- Same face identity, hairstyle, body proportions, outfit, fabric details, and accessories in every view
- The side profile must clearly show the body silhouette; the back view must clearly show the back hairstyle and outfit structure
- The right-side portrait should be crisp, flattering, and identity-accurate, framed from chest or shoulders upward
- Clean premium presentation, reference-sheet clarity, no text labels, no measurement lines, no collage chaos, no extra props, no extra people${artDirectionSuffix}

Top priority: preserve the same person and the same outfit across all views while keeping the layout clean and easy to read.`;

  const negativePrompt = 'text, labels, measurement lines, watermark, logo, extra people, extra characters, missing back view, duplicate front view, cropped feet, incomplete body, inconsistent face, inconsistent hairstyle, inconsistent outfit, busy background, chaotic collage';

  const referenceImages: string[] = [];
  const primaryReferenceImage = referenceImage || character.referenceImage;
  if (primaryReferenceImage) {
    referenceImages.push(primaryReferenceImage);
  }

  try {
    const imageUrl = await generateImage(
      prompt,
      referenceImages,
      targetAspectRatio,
      false,
      false,
      negativePrompt,
      {
        referencePackType: 'character',
        onAutoOptimizedPrompt: options?.onAutoOptimizedPrompt
          ? ({ optimizedPrompt }) => options.onAutoOptimizedPrompt?.(optimizedPrompt)
          : undefined,
      }
    );
    console.log(`✅ 角色 ${character.name} 三视图参考图生成完成`);
    logScriptProgress(`角色「${character.name}」三视图参考图生成完成`);
    return imageUrl;
  } catch (error: any) {
    console.error(`❌ 角色 ${character.name} 三视图参考图生成失败:`, error);
    logScriptProgress(`角色「${character.name}」三视图参考图生成失败`);
    throw error;
  }
};
