import React from 'react';
import assistantImage from '../images/drama-assistant.webp';
import eyesAtlas from '../images/drama-assistant-eyes.webp';
import mouthAtlas from '../images/drama-assistant-mouth.webp';
import './dramaAssistantArt.css';

interface Props {
  className?: string;
  happy?: boolean;
  alt?: string;
}

/**
 * The studio's assistant mascot. The WebP is a 512×512 illustration; the
 * expression layers (eyes / mouth) use the same coordinate system so they
 * sit right on top of the idle face when the launcher reacts to a click.
 * The SVG decal layer swaps the original "RC" marks for BigBanana branding.
 */
export default function DramaAssistantArt({ className, happy = false, alt = '' }: Props) {
  const classes = ['drama-assistant-art'];
  if (happy) classes.push('is-happy');
  if (className) classes.push(className);

  return (
    <span className={classes.join(' ')}>
      <img src={assistantImage} alt={alt} draggable={false} />
      <span
        aria-hidden="true"
        className="drama-assistant-art__eyes"
        style={{ backgroundImage: `url(${eyesAtlas})` }}
      />
      <span
        aria-hidden="true"
        className="drama-assistant-art__mouth"
        style={{ backgroundImage: `url(${mouthAtlas})` }}
      />
      <svg aria-hidden="true" className="drama-assistant-art__decals" viewBox="0 0 512 512">
        <g transform="translate(142 458) rotate(-9)">
          <text
            x="0"
            y="10"
            textAnchor="middle"
            fontFamily="'Arial Rounded MT Bold','Trebuchet MS','Segoe UI',system-ui,sans-serif"
            fontWeight="800"
            fontSize="30"
            letterSpacing="-0.8"
            fill="#f08a24"
          >
            BigBanana
          </text>
        </g>
        <path d="M238 386V400" stroke="#1d1612" strokeWidth="3" strokeLinecap="round" />
        <rect x="232" y="396" width="12" height="7" rx="2" fill="#3a2f28" stroke="#1d1612" strokeWidth="1.5" />
        <rect x="214" y="401" width="48" height="48" rx="10" fill="#f08a24" stroke="#1d1612" strokeWidth="2.5" />
        <rect
          x="218"
          y="405"
          width="40"
          height="40"
          rx="7"
          fill="none"
          stroke="#ffd7ad"
          strokeOpacity="0.55"
          strokeWidth="1.5"
        />
        <text
          x="238"
          y="432"
          textAnchor="middle"
          fontFamily="'Arial Rounded MT Bold','Trebuchet MS','Segoe UI',system-ui,sans-serif"
          fontWeight="800"
          fontSize="22"
          fill="#ffffff"
        >
          BB
        </text>
      </svg>
    </span>
  );
}
