import { siteRequest } from './siteNetwork';
import { demandLabel } from './searchDemandTerms.mjs';

export function demandIntent(source) {
  return {source, id:window.crypto.randomUUID()};
}

export function reportMiss(intent, query) {
  if (!intent?.id || !intent.source) return;
  // No identifiers, VINs, garage data or raw search text are sent to analytics.
  void siteRequest('/api/shop/search-miss', 'POST', {
    event_id:intent.id, source:intent.source, label:demandLabel(query),
  });
}

export function recordFinderMiss(form) {
  reportMiss(demandIntent('finder'), form.query?.trim() || form.cross_number);
}
