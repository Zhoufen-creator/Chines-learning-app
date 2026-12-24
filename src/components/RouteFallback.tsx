/* eslint-disable react-refresh/only-export-components */
import {
  Component,
  lazy,
  Suspense,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from 'react';
import { vi } from '../i18n/vi';

type PageModule = { default: ComponentType };

/** Resets of the lazy pages whose chunk failed to load, run when the user retries. */
const failedPages = new Set<() => void>();

/** Lets every page whose chunk failed load again on its next render. */
function retryFailedPages(): void {
  const resets = [...failedPages];
  failedPages.clear();
  for (const reset of resets) reset();
}

/**
 * A page loaded with a dynamic import, like React.lazy. React.lazy keeps a failed import
 * failed for good, so after a failure this swaps in a fresh lazy component that the retry
 * button of RouteBoundary can load again.
 */
export function lazyPage(load: () => Promise<PageModule>): ComponentType {
  let inner: LazyExoticComponent<ComponentType>;
  const reset = (): void => {
    inner = lazy(() =>
      load().catch((error: unknown) => {
        failedPages.add(reset);
        throw error;
      }),
    );
  };
  reset();
  function LazyPage() {
    const Inner = inner;
    return <Inner />;
  }
  return LazyPage;
}

/** Shown in place of a page while its chunk loads; the shell around it stays. */
export function RouteLoading() {
  return (
    <p role="status" className="text-ink-muted">
      {vi.route.loading}
    </p>
  );
}

interface RouteErrorBoundaryProps {
  /** A new value (e.g. the path) clears the error, so navigating away recovers. */
  resetKey: string;
  children: ReactNode;
}

interface RouteErrorBoundaryState {
  failed: boolean;
}

class RouteErrorBoundary extends Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  state: RouteErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): RouteErrorBoundaryState {
    return { failed: true };
  }

  componentDidUpdate(previous: RouteErrorBoundaryProps): void {
    if (previous.resetKey !== this.props.resetKey && this.state.failed) {
      this.retry();
    }
  }

  retry = (): void => {
    retryFailedPages();
    this.setState({ failed: false });
  };

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="space-y-3">
        <p className="text-danger-ink">{vi.route.loadError}</p>
        <button
          type="button"
          onClick={this.retry}
          className="min-h-11 rounded-lg bg-primary px-4 py-2 font-medium text-on-primary"
        >
          {vi.route.retry}
        </button>
      </div>
    );
  }
}

/**
 * Wraps the routes: one Suspense boundary with a short loading status while a page chunk
 * loads, and an error message with a retry button when a chunk fails to load.
 */
export function RouteBoundary({
  resetKey,
  children,
}: {
  resetKey: string;
  children: ReactNode;
}) {
  return (
    <RouteErrorBoundary resetKey={resetKey}>
      <Suspense fallback={<RouteLoading />}>{children}</Suspense>
    </RouteErrorBoundary>
  );
}
