import { useEffect, useRef } from 'react';
import { BRAND_MARKUP, mountAvoptBrand } from './avopt-brand.js';
import './avopt-brand.css';

/** Animated AVOPT identity. Keep navigation in the existing parent Link. */
export default function AvoptBrand({
  routeKey,
  width = 300,
  maxDpr = 2.5,
  className = '',
}) {
  const elementRef = useRef(null);
  const animationRef = useRef(null);
  const previousRouteKey = useRef(routeKey);

  useEffect(() => {
    const element = elementRef.current;
    if (!element) return undefined;

    const animation = mountAvoptBrand(element, { maxDpr });
    animationRef.current = animation;

    return () => {
      animation.destroy();
      if (animationRef.current === animation) animationRef.current = null;
    };
  }, [maxDpr]);

  useEffect(() => {
    if (Object.is(previousRouteKey.current, routeKey)) return;
    previousRouteKey.current = routeKey;
    animationRef.current?.restart();
  }, [routeKey]);

  // Only bundled, trusted static markup is inserted; never pass user HTML here.
  return (
    <span
      ref={elementRef}
      className={`avopt-brand${className ? ` ${className}` : ''}`}
      role="img"
      aria-label="AVOPT.STORE"
      data-avopt-intro="pending"
      style={{ '--avopt-brand-width': `${width}px` }}
      dangerouslySetInnerHTML={{ __html: BRAND_MARKUP }}
    />
  );
}
