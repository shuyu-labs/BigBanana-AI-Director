import React, { useEffect, useRef, useState } from 'react';
import { Play, Square } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { measureAudioDurationMs } from '../../services/subtitleService';
import { getVoiceTiming, type SpeakerGroup } from './voicePreflight';

interface TimingProps {
  text: string;
  language: string;
  audio?: string;
  planned: number;
}

export const VoiceTiming: React.FC<TimingProps> = ({ audio, text, language, planned }) => {
  const { t } = useTranslation('shotExecution');
  const [duration, setDuration] = useState<number | null>(null);
  useEffect(() => {
    setDuration(null);
    if (!audio) return;
    let cancelled = false;
    void measureAudioDurationMs(audio).then((value) => { if (!cancelled) setDuration(value); });
    return () => { cancelled = true; };
  }, [audio]);
  const timing = getVoiceTiming(text, language, planned, duration);
  return (
    <span className={`block text-xs leading-5 ${timing.exceeds ? 'font-semibold text-[var(--error-text)]' : 'text-[var(--text-secondary)]'}`}>
      {t(timing.measured ? 'dubbing.batch.actualDuration' : 'dubbing.batch.estimatedDuration', { seconds: timing.seconds.toFixed(1) })}
      {planned > 0 && <> · {t('dubbing.batch.planned', { seconds: planned })}</>}
      {timing.exceeds && <> · {t('dubbing.batch.overrun')}</>}
    </span>
  );
};

const SpeakerPreview: React.FC<{ group: SpeakerGroup; name: string }> = ({ group, name }) => {
  const { t } = useTranslation('shotExecution');
  const [playing, setPlaying] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const speech = useRef<SpeechSynthesisUtterance | null>(null);
  const stop = () => {
    if (!speech.current) return;
    speech.current.onend = null;
    speech.current.onerror = null;
    speech.current = null;
    window.speechSynthesis.cancel();
  };
  useEffect(() => () => stop(), [group.audio]);
  const line = group.items.find((item) => item.text)?.text;
  if (!line) return null;
  if (group.audio) {
    return (
      <label className="flex flex-wrap items-center gap-2 text-xs font-normal">
        {t('dubbing.batch.previewExisting', { name })}
        <audio controls preload="none" src={group.audio} className="h-8 w-52" />
      </label>
    );
  }

  const toggle = () => {
    if (playing) {
      stop();
      setPlaying(false);
      return;
    }
    const engine = window.speechSynthesis;
    const language = /[\u3400-\u9fff]/.test(line) ? 'zh' : 'en';
    const voice = engine?.getVoices().find((option) => option.localService && option.lang.startsWith(language));
    if (!voice || typeof SpeechSynthesisUtterance === 'undefined') {
      setUnavailable(true);
      return;
    }
    setUnavailable(false);
    const sample = new SpeechSynthesisUtterance(line);
    speech.current = sample;
    sample.voice = voice;
    sample.lang = voice.lang;
    sample.onend = sample.onerror = () => {
      speech.current = null;
      setPlaying(false);
    };
    setPlaying(true);
    engine.speak(sample);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={toggle} className="inline-flex items-center gap-1 rounded-md border border-[var(--text-secondary)] px-2 py-1 text-xs">
        {playing ? <Square size={12} /> : <Play size={12} />}
        {t(playing ? 'dubbing.batch.stop' : 'dubbing.batch.previewLocal', { name })}
      </button>
      <span role="status" className="font-normal">{t(unavailable ? 'dubbing.batch.noLocalVoice' : 'dubbing.batch.localHint')}</span>
    </div>
  );
};

export default SpeakerPreview;
