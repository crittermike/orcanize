import { useEffect } from 'react';
import { Home } from './Home';
import Plan from './Plan';
import { replaceSlug, usePathname } from './router';

export default function App() {
  const path = usePathname();
  const segments = path.replace(/^\/+/, '').split('/').filter(Boolean);
  // Slugs are always lowercase, so /Q4-Plan means /q4-plan. Project IDs keep their case.
  const rawSlug = segments[0];
  const slug = rawSlug?.toLowerCase();
  const isLegacyCapacity = segments[1] === 'capacity';
  // /<slug>/p/<projectId> opens that project's editor.
  const projectId = segments[1] === 'p' ? segments[2] : undefined;

  useEffect(() => {
    if (rawSlug && rawSlug !== slug) replaceSlug(slug!);
  }, [rawSlug, slug]);

  // Fold legacy /<slug>/capacity URL into the unified single-page view.
  useEffect(() => {
    if (isLegacyCapacity && slug) {
      window.history.replaceState(null, '', '/' + slug);
      window.dispatchEvent(new Event('app-navigate'));
    }
  }, [isLegacyCapacity, slug]);

  if (path === '/' || path === '') return <Home />;
  if (!slug) return <Home />;
  return <Plan key={slug} slug={slug} projectId={projectId} />;
}
