import React from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { useDialogFocus } from '../../hooks/useDialogFocus';

interface ImagePreviewModalProps {
  imageUrl: string | null;
  title?: string;
  onClose: () => void;
}

const ImagePreviewModal: React.FC<ImagePreviewModalProps> = ({ imageUrl, title, onClose }) => {
  const { t } = useTranslation('shotExecution');
  const dialogRef = useDialogFocus<HTMLDivElement>(!!imageUrl, { onEscape: onClose });
  if (!imageUrl) return null;

  return (
    <div 
      role="dialog"
      ref={dialogRef}
      tabIndex={-1}
      aria-modal="true"
      aria-label={title || t('imagePreview.title', { defaultValue: '图片预览' })}
      className="fixed inset-0 z-50 bg-[var(--overlay-full)] backdrop-blur-md flex items-center justify-center animate-in fade-in duration-200"
      onClick={onClose}
      onKeyDown={(event) => {
        if (event.key === 'Tab') {
          event.preventDefault();
          event.currentTarget.querySelector('button')?.focus();
        }
      }}
    >
      <button aria-label={t('common:actions.close')} 
        className="absolute top-6 right-6 p-3 bg-black/70 hover:bg-black rounded-full text-white transition-colors z-10"
        onClick={(event) => { event.stopPropagation(); onClose(); }}
      >
        <X className="w-6 h-6" />
      </button>
      
      {title && (
        <div className="absolute top-6 left-6 z-10">
            <div className="bg-[var(--overlay-medium)] backdrop-blur-sm px-4 py-2 rounded-lg border border-[var(--overlay-border)]">
            <h3 className="text-white font-bold text-sm">{title}</h3>
          </div>
        </div>
      )}
      
      <div className="flex items-center justify-center p-8 w-full h-full">
        <img 
          src={imageUrl} 
          className="max-w-[90vw] max-h-[90vh] object-contain rounded-lg shadow-2xl"
          onClick={(e) => e.stopPropagation()}
          alt={title || t('imagePreview.fallbackAlt')}
        />
      </div>
      
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-10">
        <div className="bg-[var(--overlay-medium)] backdrop-blur-sm px-4 py-2 rounded-full border border-[var(--overlay-border)]">
          <p className="text-white text-xs">{t('imagePreview.clickAnywhereClose')}</p>
        </div>
      </div>
    </div>
  );
};

export default ImagePreviewModal;
