import React, { useEffect, useRef, useState } from 'react';

interface LazyImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src?: string;
  eager?: boolean;
  rootMargin?: string;
  scrollRoot?: Element | null;
}

const LazyImage: React.FC<LazyImageProps> = ({
  src,
  eager = false,
  rootMargin = '120px 0px',
  scrollRoot,
  loading,
  decoding,
  ...props
}) => {
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [shouldLoad, setShouldLoad] = useState(() => eager);

  useEffect(() => {
    if (!src) {
      setShouldLoad(false);
      return;
    }

    if (eager || shouldLoad) {
      setShouldLoad(true);
      return;
    }

    const node = imageRef.current;
    if (!node) return;

    if (typeof IntersectionObserver !== 'function') {
      setShouldLoad(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setShouldLoad(true);
        observer.disconnect();
      },
      {
        root: scrollRoot || null,
        rootMargin,
        threshold: 0.01,
      }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [eager, rootMargin, scrollRoot, shouldLoad, src]);

  return (
    <img
      {...props}
      ref={imageRef}
      src={shouldLoad ? src : undefined}
      loading={loading || (eager ? 'eager' : 'lazy')}
      decoding={decoding || 'async'}
    />
  );
};

export default React.memo(LazyImage);
