/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useState, type ReactNode } from 'react';
import {
  createContentRepository,
  type ContentRepository,
} from './ContentRepository';

const ContentContext = createContext<ContentRepository | null>(null);

interface ContentProviderProps {
  /** Override for tests; defaults to a fetch-based repository. */
  repository?: ContentRepository;
  children: ReactNode;
}

export function ContentProvider({
  repository,
  children,
}: ContentProviderProps) {
  const [fallback] = useState(() => createContentRepository());
  return (
    <ContentContext.Provider value={repository ?? fallback}>
      {children}
    </ContentContext.Provider>
  );
}

export function useContent(): ContentRepository {
  const repository = useContext(ContentContext);
  if (!repository) {
    throw new Error('useContent must be used inside a ContentProvider');
  }
  return repository;
}
