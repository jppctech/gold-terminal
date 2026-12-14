import { notFound } from 'next/navigation';
import Terminal from '../terminal';
import { sections } from '../../lib/navigation.mjs';

export default async function WorkspacePage({ params }) {
  const { section } = await params;
  if (!Object.hasOwn(sections, section) || section === 'chart') notFound();
  return <Terminal />;
}
